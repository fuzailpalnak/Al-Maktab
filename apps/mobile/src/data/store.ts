import type { Book, StudyBook, Title } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import type { Note, Notebook } from "../study/model.ts";
import type { Database, Sql, Value } from "./sql.ts";

export interface ShelfBook extends Pick<Book, "id" | "title" | "name" | "author" | "edition"> { notes: number; professors: number; /** On the same texts, written in other books */ linked: number }
export interface NotebookRow extends Notebook { notes: number }
export interface NewNote extends Pick<Note, "notebookId" | "target" | "from" | "to" | "quote" | "heading" | "body"> {}
/** What is being written, kept so that a phone call or a closed app loses nothing. */
export interface Draft { target: string; row: string; from: number | null; to: number | null; editing: string | null; body: string }

interface NoteRow {
  id: string; notebook_id: string; book_id: number; target: string; word_from: number | null; word_to: number | null;
  quote: string; heading: string; body: string; created_at: number; professor: string; started_at: number;
}
const toNote = (r: NoteRow): Note => ({
  id: r.id, notebookId: r.notebook_id, bookId: r.book_id, target: r.target, from: r.word_from, to: r.word_to,
  quote: r.quote, heading: r.heading, body: r.body, createdAt: r.created_at, professor: r.professor, startedAt: r.started_at,
});
const NOTE = `SELECT n.id, n.notebook_id, n.book_id, n.target, n.word_from, n.word_to, n.quote, n.heading, n.body, n.created_at,
                     b.professor, b.started_at
                FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0`;
export const searchText = (n: { body: string; quote: string; heading: string }) => fold(`${n.heading} ${n.quote} ${n.body}`);

/** All that the app keeps on the phone. Every screen reads from here, never from the network. */
export class Store {
  readonly db: Database;
  readonly #newId: () => string;
  readonly #now: () => number;
  readonly #listeners = new Set<() => void>();

  constructor(db: Database, newId: () => string, now: () => number = Date.now) {
    this.db = db;
    this.#newId = newId;
    this.#now = now;
  }

  /** Called after every change. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  changed(): void { for (const l of this.#listeners) l(); }

  // --- books ---

  async shelf(): Promise<ShelfBook[]> {
    const rows = await this.db.all<Omit<ShelfBook, "title"> & { title: string }>(`
      SELECT k.id, k.title, k.name, k.author, k.edition,
             (SELECT count(*) FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE b.book_id = k.id AND n.deleted = 0) AS notes,
             (SELECT count(DISTINCT b.professor) FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE b.book_id = k.id AND n.deleted = 0) AS professors,
             (SELECT count(*) FROM book_texts t JOIN notes n ON n.target = t.key AND n.deleted = 0 AND n.book_id <> k.id
                JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE t.book_id = k.id) AS linked
        FROM books k ORDER BY k.added_at DESC, k.id`);
    return rows.map((r) => ({ ...r, title: JSON.parse(r.title) as Title }));
  }

  async saveBook(book: StudyBook): Promise<void> {
    const keys = [...new Set(book.sections.flatMap((s) => [s.key, ...s.units.map((u) => u.key)]))];
    await this.db.transaction(async (sql) => {
      await sql.run(`INSERT INTO books (id, edition, title, name, author, added_at, data) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET edition = excluded.edition, title = excluded.title, name = excluded.name, author = excluded.author, data = excluded.data`,
      book.id, book.edition, JSON.stringify(book.title), book.name, book.author, this.#now(), JSON.stringify(book));
      await sql.run("DELETE FROM book_texts WHERE book_id = ?", book.id);
      for (let i = 0; i < keys.length; i += 200) {
        const some = keys.slice(i, i + 200);
        await sql.run(`INSERT INTO book_texts (key, book_id) VALUES ${some.map(() => "(?, ?)").join(", ")}`, ...some.flatMap((k): Value[] => [k, book.id]));
      }
    });
    this.changed();
  }

  async book(id: number): Promise<StudyBook | null> {
    const row = await this.db.get<{ data: string }>("SELECT data FROM books WHERE id = ?", id);
    return row && (JSON.parse(row.data) as StudyBook);
  }

  // --- notebooks ---

  async notebooks(bookId: number): Promise<NotebookRow[]> {
    return this.db.all<NotebookRow>(`
      SELECT b.id, b.book_id AS bookId, b.professor, b.started_at AS startedAt,
             (SELECT count(*) FROM notes n WHERE n.notebook_id = b.id AND n.deleted = 0) AS notes
        FROM notebooks b WHERE b.book_id = ? AND b.deleted = 0 ORDER BY b.started_at DESC`, bookId);
  }
  async notebook(id: string): Promise<Notebook | null> {
    return this.db.get<Notebook>("SELECT id, book_id AS bookId, professor, started_at AS startedAt FROM notebooks WHERE id = ? AND deleted = 0", id);
  }
  async professors(): Promise<string[]> {
    return (await this.db.all<{ professor: string }>("SELECT professor FROM notebooks WHERE deleted = 0 GROUP BY professor ORDER BY max(started_at) DESC LIMIT 12")).map((r) => r.professor);
  }
  async start(bookId: number, professor: string): Promise<string> {
    const id = this.#newId(), now = this.#now();
    await this.db.run("INSERT INTO notebooks (id, book_id, professor, started_at, updated_at) VALUES (?, ?, ?, ?, ?)", id, bookId, professor.trim(), now, now);
    this.changed();
    return id;
  }

  // --- notes ---

  /** Everything to study in a book: its own notes, and those written in other books on texts it prints too. */
  async notesForBook(bookId: number): Promise<Note[]> {
    return (await this.db.all<NoteRow>(`${NOTE} WHERE n.deleted = 0 AND (n.target IN (SELECT key FROM book_texts WHERE book_id = ?) OR n.book_id = ?) ORDER BY n.created_at`, bookId, bookId)).map(toNote);
  }
  /** Only what was written with one professor: nothing else is shown while writing. */
  async notesIn(notebookId: string): Promise<Note[]> {
    return (await this.db.all<NoteRow>(`${NOTE} WHERE n.deleted = 0 AND n.notebook_id = ? ORDER BY n.created_at`, notebookId)).map(toNote);
  }
  async search(typed: string, limit = 100): Promise<Note[]> {
    const words = fold(typed).split(" ").filter(Boolean);
    if (!words.length) return [];
    return (await this.db.all<NoteRow>(`${NOTE} WHERE n.deleted = 0 AND ${words.map(() => "instr(n.search, ?) > 0").join(" AND ")} ORDER BY n.created_at DESC LIMIT ?`, ...words, limit)).map(toNote);
  }

  async addNote(note: NewNote): Promise<string> {
    const id = this.#newId(), now = this.#now();
    await this.db.run(`INSERT INTO notes (id, notebook_id, book_id, target, word_from, word_to, quote, heading, body, search, created_at, updated_at)
      SELECT ?, id, book_id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM notebooks WHERE id = ?`,
    id, note.target, note.from, note.to, note.quote, note.heading, note.body, searchText(note), now, now, note.notebookId);
    this.changed();
    return id;
  }
  async editNote(id: string, body: string): Promise<void> {
    const old = await this.db.get<{ quote: string; heading: string }>("SELECT quote, heading FROM notes WHERE id = ?", id);
    if (!old) return;
    await this.db.run("UPDATE notes SET body = ?, search = ?, updated_at = ?, dirty = 1 WHERE id = ?", body, searchText({ ...old, body }), this.#now(), id);
    this.changed();
  }
  /** Kept as a deleted row, so that it can be brought back and other phones hear of it. */
  async setDeleted(id: string, deleted: boolean): Promise<void> {
    await this.db.run("UPDATE notes SET deleted = ?, updated_at = ?, dirty = 1 WHERE id = ?", deleted ? 1 : 0, this.#now(), id);
    this.changed();
  }

  // --- small things to remember ---

  async remember(key: string, value: unknown, sql: Sql = this.db): Promise<void> {
    if (value === null) await sql.run("DELETE FROM meta WHERE key = ?", key);
    else await sql.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
  }
  async recall<T>(key: string, sql: Sql = this.db): Promise<T | null> {
    const row = await sql.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
    return row && (JSON.parse(row.value) as T);
  }
}
