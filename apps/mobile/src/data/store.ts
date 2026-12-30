import type { Book, StudyBook, StudySection, Title } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { isSection, kindsOf, ownText, rowsOf, targetOf, type Note, type Row, type Teacher } from "../study/model.ts";
import { plainTitle, sameName, textName } from "../study/names.ts";
import { isShamela, SHAMELA, type Chapter, type Part } from "../study/shamela.ts";
import type { Database, Sql, Value } from "./sql.ts";

export interface ShelfBook extends Pick<Book, "id" | "title" | "name" | "author" | "edition"> { notes: number; /** Those its notes are under */ teachers: string[]; /** On the same texts, written in other books */ linked: number }
export interface NewNote extends Pick<Note, "notebooks" | "target" | "from" | "to" | "quote" | "heading" | "body"> {}
/** What is being written, kept so that a phone call or a closed app loses nothing. */
export interface Draft { target: string; row: string; from: number | null; to: number | null; editing: string | null; body: string; /** The notebooks, when they are not simply those of the lesson */ who?: string[] | null }

/** Where the reader was left, and how far into the book, 0 to 1. */
export interface Last { bookId: number; far?: number }
export interface Resume { book: ShelfBook; far: number }
/** A lesson still goes on when the book was left for less than this, on the same day. */
const PAUSE = 3 * 3_600_000;
/** The notes on one text that were written in one book, as they are listed. */
export interface InBook { bookId: number; /** Null while the book is not on this phone */ name: string | null; notes: number; /** The newest of them, or the newest that has the words searched for */ note: string }
/** A text or a title with notes, as it is listed: without its book open. */
export interface NotedText { target: string; name: string; lang: string; text: string; /** The one noted in last first */ books: InBook[]; /** Of the newest note */ at: number }
/** What is kept of a book of Shamela besides its parts. */
export interface ShamelaBook extends StudyBook { chapters: Chapter[] }
export interface PartHere extends Part { here: boolean; /** Letters it takes up */ size: number }
/** One text to remember, and the book to show it from. */
export interface ToRevise { target: string; bookId: number }

/** Texts in one round of revision: as many as the star has points. */
export const ROUND = 8;

const notebooksOf = (r: { notebook_id: string; also: string }) => [r.notebook_id, ...(r.also === "[]" ? [] : JSON.parse(r.also) as string[])];
interface NoteRow {
  id: string; notebook_id: string; book_id: number; target: string; word_from: number | null; word_to: number | null;
  quote: string; heading: string; body: string; created_at: number; also: string;
}
const toNote = (r: NoteRow, names: Map<string, string>): Note => ({
  id: r.id, notebooks: notebooksOf(r), teachers: [...new Set(notebooksOf(r).flatMap((id) => names.get(id) ?? []))], bookId: r.book_id, target: r.target, from: r.word_from, to: r.word_to,
  quote: r.quote, heading: r.heading, body: r.body, createdAt: r.created_at,
});
const NOTE = `SELECT n.id, n.notebook_id, n.book_id, n.target, n.word_from, n.word_to, n.quote, n.heading, n.body, n.created_at, n.also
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
    const rows = await this.db.all<Omit<ShelfBook, "title" | "teachers"> & { title: string }>(`
      SELECT k.id, k.title, k.name, k.author, k.edition,
             (SELECT count(*) FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE b.book_id = k.id AND n.deleted = 0) AS notes,
             (SELECT count(*) FROM book_texts t JOIN notes n ON n.target = t.key AND n.deleted = 0 AND n.book_id <> k.id
                JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE t.book_id = k.id) AS linked
        FROM books k ORDER BY k.added_at DESC, k.id`);
    const names = await this.#names();
    const with_ = await this.db.all<{ id: string; bookId: number }>(`SELECT id, book_id AS bookId FROM notebooks b WHERE deleted = 0
      AND (EXISTS (SELECT 1 FROM notes n WHERE n.notebook_id = b.id AND n.deleted = 0)
        OR id IN (SELECT j.value FROM notes n, json_each(n.also) j WHERE n.also <> '[]' AND n.deleted = 0)) ORDER BY started_at, id`);
    return rows.map((r) => ({ ...r, title: JSON.parse(r.title) as Title, teachers: [...new Set(with_.filter((b) => b.bookId === r.id).map((b) => names.get(b.id)!))] }));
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
      await this.#index(sql, book);
    });
    this.changed();
  }
  /** A book of Shamela and those of its parts that are given; the others are fetched when they are wanted. */
  async saveShamela(book: ShamelaBook, parts: Part[], texts: StudySection[][]): Promise<void> {
    await this.db.transaction(async (sql) => {
      await sql.run(`INSERT INTO books (id, edition, title, name, author, added_at, data) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        book.id, book.edition, JSON.stringify(book.title), book.name, book.author, this.#now(), JSON.stringify(book));
      for (let i = 0; i < parts.length; i += 200) {
        const some = parts.slice(i, i + 200);
        await sql.run(`INSERT OR IGNORE INTO parts (book_id, nth, page, page_end) VALUES ${some.map(() => "(?, ?, ?, ?)").join(", ")}`, ...some.flatMap((p, k): Value[] => [book.id, i + k, p.page, p.end]));
      }
      for (const [nth, sections] of texts.entries()) await this.#putPart(sql, book, nth, sections);
    });
    this.changed();
  }
  async savePart(book: ShamelaBook, nth: number, sections: StudySection[]): Promise<void> {
    await this.db.transaction((sql) => this.#putPart(sql, book, nth, sections));
    this.changed();
  }
  async #putPart(sql: Sql, book: ShamelaBook, nth: number, sections: StudySection[]): Promise<void> {
    await sql.run("UPDATE parts SET data = ? WHERE book_id = ? AND nth = ?", JSON.stringify(sections), book.id, nth);
    const keys = [...new Set(sections.flatMap((s) => [s.key, ...s.units.map((u) => u.key)]))];
    for (let i = 0; i < keys.length; i += 200) {
      const some = keys.slice(i, i + 200);
      await sql.run(`INSERT OR IGNORE INTO book_texts (key, book_id, part) VALUES ${some.map(() => "(?, ?, ?)").join(", ")}`, ...some.flatMap((k): Value[] => [k, book.id, nth]));
    }
    await this.#index(sql, { ...book, sections }, false);
  }
  /** What a book of Shamela is, with its contents and without its text. */
  async shamela(bookId: number): Promise<ShamelaBook | null> {
    const row = isShamela(bookId) ? await this.db.get<{ data: string }>("SELECT data FROM books WHERE id = ?", bookId) : null;
    return row && (JSON.parse(row.data) as ShamelaBook);
  }
  async parts(bookId: number): Promise<PartHere[]> {
    return (await this.db.all<Part & { size: number | null }>("SELECT page, page_end AS end, length(data) AS size FROM parts WHERE book_id = ? ORDER BY nth", bookId)).map((p) => ({ ...p, here: p.size !== null, size: p.size ?? 0 }));
  }
  /** The text of one part, or null when it is not on this phone yet. */
  async partOf(bookId: number, nth: number): Promise<StudySection[] | null> {
    const row = await this.db.get<{ data: string | null }>("SELECT data FROM parts WHERE book_id = ? AND nth = ?", bookId, nth);
    return row?.data ? JSON.parse(row.data) as StudySection[] : null;
  }
  /** Texts of a book that have notes and are not on this phone. */
  async awayIn(bookId: number): Promise<string[]> {
    return (await this.db.all<{ target: string }>(`SELECT DISTINCT target FROM notes WHERE book_id = ? AND deleted = 0 AND target NOT IN (SELECT key FROM book_texts WHERE book_id = ?)`, bookId, bookId)).map((r) => r.target);
  }
  /** `fresh`: nothing of the book is listed any more but this. */
  async #index(sql: Sql, book: StudyBook, fresh = true): Promise<void> {
    const texts = new Map<string, { name: string; lang: string; text: string; search: string }>();
    for (const { section, unit, title, words, lang } of rowsOf(book)) {
      const key = unit?.key ?? section.key, first = texts.get(key);
      const search = fold(unit ? [...unit.lines, ...unit.translations].map((l) => l.text).join(" ") : `${title.script?.text ?? ""} ${title.roman}`);
      // a text can stand twice in a book: listed as it stands first, like on its own page, and found by either
      if (first) first.search += ` ${search}`;
      else texts.set(key, { name: unit ? textName(unit, kindsOf(unit)) : "Title", lang, text: unit ? ownText(unit).split(" ").slice(0, 40).join(" ") : words.join(" "), search });
    }
    if (fresh) await sql.run("DELETE FROM texts WHERE book_id = ?", book.id);
    const all = [...texts].map(([key, t]): Value[] => [key, book.id, t.name, t.lang, t.text, t.search]);
    for (let i = 0; i < all.length; i += 100) {
      const some = all.slice(i, i + 100);
      await sql.run(`INSERT OR IGNORE INTO texts (key, book_id, name, lang, text, search) VALUES ${some.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}`, ...some.flat());
    }
  }
  /** Books that were on the phone before their texts and titles could be searched and listed. */
  async indexOld(): Promise<void> {
    let some = false;
    for (const { id } of await this.db.all<{ id: number }>("SELECT id FROM books WHERE id < ? AND id NOT IN (SELECT book_id FROM texts)", SHAMELA)) {
      const book = await this.book(id);
      if (book) { await this.db.transaction((sql) => this.#index(sql, book)); some = true; }
    }
    if (some) this.changed();
  }
  /** Books saved before footnotes knew the word they belong to. */
  async withoutPlaces(): Promise<number[]> {
    return (await this.db.all<{ id: number }>(`SELECT id FROM books WHERE instr(data, '"footnotes":[{') > 0 AND instr(data, '"word":') = 0`)).map((r) => r.id);
  }
  /** A book as far as it is on this phone. Of a book of Shamela, which can be long, only the parts with these `targets`, if any are given. */
  async book(id: number, targets?: string[]): Promise<StudyBook | null> {
    const row = await this.db.get<{ data: string }>("SELECT data FROM books WHERE id = ?", id), book = row && (JSON.parse(row.data) as StudyBook);
    if (!book || !isShamela(id)) return book;
    const parts = await this.db.all<{ data: string }>(`SELECT data FROM parts WHERE book_id = ? AND data IS NOT NULL
      ${targets ? "AND nth IN (SELECT part FROM book_texts WHERE book_id = ? AND key IN (SELECT value FROM json_each(?)))" : ""} ORDER BY nth`, id, ...(targets ? [id, JSON.stringify(targets)] : []));
    return { ...book, sections: parts.flatMap((p) => JSON.parse(p.data) as StudySection[]) };
  }

  /** The book to go on with: the one open last, or the one added last. */
  async resume(): Promise<Resume | null> {
    const books = await this.shelf(), last = await this.recall<Last>("last");
    const book = books.find((b) => b.id === last?.bookId) ?? books[0];
    if (!book) return null;
    return { book, far: last?.bookId === book.id ? last.far ?? 0 : 0 };
  }
  /** Books that notes were written in and that are not on this phone yet. Those of our own library first: they come at once. */
  async missing(): Promise<number[]> {
    return (await this.db.all<{ id: number }>("SELECT DISTINCT book_id AS id FROM notebooks WHERE deleted = 0 AND book_id NOT IN (SELECT id FROM books) ORDER BY id")).map((r) => r.id);
  }
  /** Long books that are here without some of the parts their notes stand on. */
  async lacking(): Promise<number[]> {
    return (await this.db.all<{ id: number }>(`SELECT DISTINCT p.book_id AS id FROM parts p JOIN notes n ON n.book_id = p.book_id AND n.deleted = 0
      WHERE p.data IS NULL AND n.target NOT IN (SELECT key FROM book_texts WHERE book_id = p.book_id)`)).map((r) => r.id);
  }

  // --- teachers ---

  /** What to call the owner of each notebook: the same name everywhere, as it was typed first. */
  async #names(): Promise<Map<string, string>> {
    const first = new Map<string, string>();
    return new Map((await this.db.all<{ id: string; professor: string }>("SELECT id, professor FROM notebooks WHERE deleted = 0 ORDER BY started_at, id")).map(({ id, professor }) => {
      const same = sameName(professor), name = first.get(same) ?? professor.trim();
      first.set(same, name);
      return [id, name];
    }));
  }
  /** Everyone studied under, in any book, the first one first. */
  async allTeachers(): Promise<string[]> { return [...new Set((await this.#names()).values())]; }
  /** Those a book is studied under, the one of the last lesson first. */
  async teachers(bookId: number): Promise<Teacher[]> {
    const names = await this.#names(), lessons = await this.#lessons(bookId), all = new Map<string, Teacher>(), under = new Map<string, Set<string>>();
    const books = await this.db.all<{ id: string; at: number }>("SELECT id, started_at AS at FROM notebooks WHERE book_id = ? AND deleted = 0 ORDER BY started_at DESC, id", bookId);
    for (const { id, at } of books) {
      const name = names.get(id)!, one = all.get(name) ?? { id, ids: [], name, notes: 0, at };
      one.ids.push(id);
      one.at = Math.max(one.at, lessons[id] ?? 0);
      all.set(name, one);
    }
    for (const n of await this.db.all<{ id: string; notebook_id: string; also: string; created_at: number }>(`SELECT id, notebook_id, also, created_at FROM notes
      WHERE deleted = 0 AND notebook_id IN (SELECT id FROM notebooks WHERE book_id = ? AND deleted = 0)`, bookId)) {
      const [own, ...also] = notebooksOf(n).map((id) => names.get(id) ?? "");
      for (const name of new Set([own!, ...also])) under.set(name, (under.get(name) ?? new Set()).add(n.id));
      const first = all.get(own!); // a teacher who was added to a note later had no lesson on that day
      if (first) first.at = Math.max(first.at, n.created_at);
    }
    return [...all.values()].map((t) => ({ ...t, notes: under.get(t.name)?.size ?? 0 })).sort((a, b) => b.at - a.at);
  }
  /** The notebook of a teacher in a book. Someone studied under before keeps the one there is. */
  async start(bookId: number, name: string): Promise<string> {
    const known = (await this.teachers(bookId)).find((t) => sameName(t.name) === sameName(name));
    if (known) return known.id;
    const id = this.#newId(), now = this.#now();
    await this.db.run("INSERT INTO notebooks (id, book_id, professor, started_at, updated_at) VALUES (?, ?, ?, ?, ?)", id, bookId, name.trim().replace(/\s+/g, " "), now, now);
    this.changed();
    return id;
  }

  /** When this phone was last used in a lesson, by notebook. */
  async #lessons(bookId: number): Promise<Record<string, number>> { return await this.recall<Record<string, number>>(`lessons:${bookId}`) ?? {}; }
  /** The lesson under this teacher goes on now. */
  async inLesson(bookId: number, notebookId: string): Promise<void> {
    await this.remember(`lessons:${bookId}`, { ...await this.#lessons(bookId), [notebookId]: this.#now() });
  }
  /**
   * Whose lesson goes on when the app comes back to an open book, or null when that has to be asked again: it was left hours
   * ago or on another day. Yesterday's teacher is never taken for today's, not even the only one: today's may be a new one.
   */
  async lesson(bookId: number): Promise<string | null> {
    const [id, at] = Object.entries(await this.#lessons(bookId)).sort((a, b) => b[1] - a[1])[0] ?? ["", 0], now = this.#now();
    const goesOn = now - at < PAUSE && now >= at && new Date(now).toDateString() === new Date(at).toDateString();
    return goesOn ? (await this.teachers(bookId)).find((t) => t.ids.includes(id))?.id ?? null : null;
  }

  // --- notes ---

  /** Everything to study in a book: its own notes, and those written in other books on texts it prints too. */
  async notesForBook(bookId: number): Promise<Note[]> {
    return this.#notes(`AND (n.target IN (SELECT key FROM book_texts WHERE book_id = ?) OR n.book_id = ?) ORDER BY n.created_at`, bookId, bookId);
  }
  /** What was written in this book, under every teacher: shown while taking notes. */
  async notesIn(bookId: number): Promise<Note[]> { return this.#notes("AND n.book_id = ? ORDER BY n.created_at", bookId); }
  async #notes(which: string, ...params: Value[]): Promise<Note[]> {
    const names = await this.#names();
    return (await this.db.all<NoteRow>(`${NOTE} WHERE n.deleted = 0 ${which}`, ...params)).map((r) => toNote(r, names));
  }
  // --- all notes on one text ---

  /**
   * Every text and title with notes, the one noted last on top, and under it each book it was noted in. With words `typed`
   * it is the same list, only shorter: a text stays when a note on it has all of them, in the note, its text, the name of
   * its teacher or that of its book.
   */
  async notedTexts(typed = ""): Promise<NotedText[]> {
    const from = "FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE n.deleted = 0";
    // of each group SQLite takes the other columns from the row that has the max()
    const groups = await this.db.all<{ target: string; bookId: number; notes: number; at: number; note: string; heading: string }>(
      `SELECT n.target, n.book_id AS bookId, count(*) AS notes, max(n.created_at) AS at, n.body AS note, n.heading ${from} GROUP BY n.target, n.book_id ORDER BY at DESC, n.target`);
    const books = new Map((await this.db.all<{ id: number; title: string; name: string }>("SELECT id, title, name FROM books")).map((b) => [b.id, { ...b, title: JSON.parse(b.title) as Title }]));
    const found = await this.#having(fold(typed).split(" ").filter(Boolean), [...books.values()], from);
    const texts = new Map((await this.db.all<{ key: string; name: string; lang: string; text: string }>(
      "SELECT key, name, lang, text, min(book_id) FROM texts WHERE key IN (SELECT target FROM notes WHERE deleted = 0) GROUP BY key")).map((t) => [t.key, t]));
    const list = new Map<string, NotedText>();
    for (const { target, bookId, notes, at, note, heading } of groups) {
      if (found && !found.has(target)) continue;
      const book = books.get(bookId), one: InBook = { bookId, name: book ? plainTitle(book.title, book.name) : null, notes, note: found?.get(target)!.get(bookId) ?? note }, there = list.get(target);
      if (there) { there.books.push(one); continue; }
      const title = isSection(target), { name, lang, text } = texts.get(target) ?? { name: title ? "Title" : "Text", lang: !/\p{Script=Arabic}/u.test(heading) ? "en" : title ? "ur" : "ar", text: heading };
      list.set(target, { target, name, lang, text, books: [one], at });
    }
    return [...list.values()];
  }
  /** By text and book, the note that has all these words. One that says them itself goes before one whose text does. Null without words. */
  async #having(words: string[], books: { id: number; title: Title; name: string }[], from: string): Promise<Map<string, Map<number, string>> | null> {
    if (!words.length) return null;
    const names = [...await this.#names()].map(([id, name]) => ({ id, name: fold(name) })), titles = books.map((b) => ({ id: b.id, name: fold([b.name, b.title.ur, b.title.ar, b.title.roman].join(" ")) }));
    const having = (all: { id: Value; name: string }[], word: string) => JSON.stringify(all.filter((x) => x.name.includes(word)).map((x) => x.id));
    const own = `(instr(n.search, ?) > 0 OR n.book_id IN (SELECT value FROM json_each(?)) OR n.notebook_id IN (SELECT value FROM json_each(?))
      OR n.also <> '[]' AND EXISTS (SELECT 1 FROM json_each(n.also) WHERE value IN (SELECT value FROM json_each(?))))`;
    const every = (test: string) => words.map(() => test).join(" AND ");
    const params = words.map((w): Value[] => { const teachers = having(names, w); return [w, having(titles, w), teachers, teachers]; });
    const rows = await this.db.all<{ target: string; bookId: number; note: string }>(`SELECT n.target, n.book_id AS bookId, n.body AS note, max(n.created_at + CASE WHEN ${every(own)} THEN 1e14 ELSE 0 END)
      ${from} AND ${every(`(${own} OR n.target IN (SELECT key FROM texts WHERE instr(search, ?) > 0))`)} GROUP BY n.target, n.book_id`, ...params.flat(), ...words.flatMap((w, i) => [...params[i]!, w]));
    const found = new Map<string, Map<number, string>>();
    for (const { target, bookId, note } of rows) found.set(target, (found.get(target) ?? new Map<number, string>()).set(bookId, note));
    return found;
  }
  /** Every note on one text, whichever book it was written in. */
  async notesOn(target: string): Promise<Note[]> {
    return this.#notes(`AND n.target = ? ORDER BY n.created_at`, target);
  }
  /** The text as the book prints it that most of its notes were written in; null when no book here has it. */
  async textOf(target: string): Promise<Row | null> {
    const from = await this.db.get<{ id: number }>(`SELECT t.book_id AS id FROM book_texts t WHERE t.key = ?
      ORDER BY (SELECT count(*) FROM notes n WHERE n.target = t.key AND n.book_id = t.book_id AND n.deleted = 0) DESC, t.book_id LIMIT 1`, target);
    const book = from && await this.book(from.id, [target]);
    return book ? rowsOf(book).find((r) => targetOf(r) === target) ?? null : null;
  }

  async addNote({ notebooks: [own, ...also], ...note }: NewNote): Promise<string> {
    const id = this.#newId(), now = this.#now();
    await this.db.run(`INSERT INTO notes (id, notebook_id, book_id, target, word_from, word_to, quote, heading, body, search, created_at, updated_at, also)
      SELECT ?, id, book_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM notebooks WHERE id = ?`,
    id, note.target, note.from, note.to, note.quote, note.heading, note.body, searchText(note), now, now, JSON.stringify(also), own!);
    this.changed();
    return id;
  }
  async editNote(id: string, body: string): Promise<void> {
    const old = await this.db.get<{ quote: string; heading: string }>("SELECT quote, heading FROM notes WHERE id = ?", id);
    if (!old) return;
    await this.db.run("UPDATE notes SET body = ?, search = ?, updated_at = ?, dirty = 1 WHERE id = ?", body, searchText({ ...old, body }), this.#now(), id);
    this.changed();
  }
  /** Under whom a note was learned, one notebook of each. When it was written stays as it was. */
  async setNotebooks(id: string, [own, ...also]: string[]): Promise<void> {
    if (!own) return;
    await this.db.run("UPDATE notes SET notebook_id = ?, also = ?, updated_at = ?, dirty = 1 WHERE id = ?", own, JSON.stringify(also), this.#now(), id);
    this.changed();
  }
  /** Kept as a deleted row, so that it can be brought back and other phones hear of it. */
  async setDeleted(id: string, deleted: boolean): Promise<void> {
    await this.db.run("UPDATE notes SET deleted = ?, updated_at = ?, dirty = 1 WHERE id = ?", deleted ? 1 : 0, this.#now(), id);
    this.changed();
  }
  /**
   * All notes written in a book, for good, under every teacher. Only a mark of each stays, without its words: it takes them off
   * the server and off other phones too. Notes on the same texts that were written in other books stay.
   */
  async deleteNotesIn(bookId: number): Promise<void> {
    await this.db.transaction(async (sql) => {
      await sql.run(`UPDATE notes SET deleted = 1, quote = '', heading = '', body = '', search = '', updated_at = ?, dirty = 1
        WHERE book_id = ? AND (deleted = 0 OR body <> '')`, this.#now(), bookId);
      await sql.run("DELETE FROM meta WHERE key IN (?, ?)", `draft:b${bookId}`, `study:${bookId}`);
    });
    this.changed();
  }

  // --- revising ---

  /** How many texts with notes each book has, and all of them together: books share texts. */
  async toRevise(): Promise<{ all: number; books: Map<number, number> }> {
    const noted = "FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 JOIN book_texts t ON t.key = n.target WHERE n.deleted = 0";
    const all = (await this.db.get<{ n: number }>(`SELECT count(DISTINCT n.target) AS n ${noted}`))!.n;
    const books = await this.db.all<{ id: number; n: number }>(`SELECT t.book_id AS id, count(DISTINCT n.target) AS n ${noted} GROUP BY t.book_id`);
    return { all, books: new Map(books.map((b) => [b.id, b.n])) };
  }
  /** The next texts to revise, from one book or from all: never remembered first, then the longest ago. */
  async round(bookId: number | null, size = ROUND): Promise<ToRevise[]> {
    return this.db.all<ToRevise>(`
      SELECT n.target AS target, coalesce(max(CASE WHEN n.book_id = t.book_id THEN t.book_id END), min(t.book_id)) AS bookId
        FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0
        JOIN book_texts t ON t.key = n.target ${bookId === null ? "" : "AND t.book_id = ?"}
        LEFT JOIN reviews r ON r.target = n.target
       WHERE n.deleted = 0 GROUP BY n.target ORDER BY coalesce(max(r.known_at), 0), min(n.created_at), n.target LIMIT ?`,
    ...(bookId === null ? [size] : [bookId, size]));
  }
  async remembered(target: string): Promise<void> {
    await this.db.run("INSERT INTO reviews (target, known_at) VALUES (?, ?) ON CONFLICT (target) DO UPDATE SET known_at = excluded.known_at", target, this.#now());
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
