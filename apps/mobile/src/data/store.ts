import type { Book, StudyBook, StudySection, Title } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { Finder, versesIn, wordings, type Link, type Wording } from "../study/links.ts";
import { isSection, kindsOf, ownText, rowsOf, targetOf, type Note, type Row, type Teacher } from "../study/model.ts";
import { plainTitle, sameName, textName } from "../study/names.ts";
import { GRADE, isPractice, planOf, roundOf, type Answer, type Memory, type Plan, type Standing } from "../study/schedule.ts";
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
export interface InBook { bookId: number; /** Null while the book is not on this phone */ name: string | null; notes: number; /** The newest of them, or the newest that has the words searched for */ note: string; /** When the newest was written */ at: number }
/** A text or a title with notes, as it is listed: without its book open. */
export interface NotedText { target: string; name: string; lang: string; text: string; /** The one noted in last first */ books: InBook[]; /** Of the newest note */ at: number; /** Another noted text may be the same, and only a person can tell */ asks: boolean }
/** A text that stands together with another; `own` when a person put them together. */
export interface Same extends Link { own: boolean }
/** What is kept of a book of Shamela besides its parts. */
export interface ShamelaBook extends StudyBook { chapters: Chapter[] }
export interface PartHere extends Part { here: boolean; /** Letters it takes up */ size: number }
/** One text to remember, and the book to show it from. */
export interface ToRevise { target: string; bookId: number; memory: Memory | null; /** Answered today already: asked only to practise */ practice: boolean }
interface Noted extends Standing { /** All that print it */ books: number[]; bookId: number }
/** What a book has of today's texts. */
export interface BookToday { texts: number; /** New ones that wait for another day */ fresh: number; /** The day the soonest comes back */ next: number | null }
export interface Today { done: number; texts: number; next: Plan<Noted>["next"]; books: Map<number, BookToday> }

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
const HAS_NOTES = "IN (SELECT n.target FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 WHERE n.deleted = 0)";
/** What was found of two texts stands only until a person has said something. */
const UNANSWERED = "NOT EXISTS (SELECT 1 FROM answers w WHERE w.a = min(l.a, l.b) AND w.b = max(l.a, l.b) AND w.same IS NOT NULL)";
/** All pairs of texts that are the same, each from both sides. */
const SAME = `(SELECT l.a, l.b FROM links l WHERE l.verdict = 'same' AND ${UNANSWERED}
  UNION ALL SELECT a, b FROM answers WHERE same = 1 UNION ALL SELECT b, a FROM answers WHERE same = 1)`;
/** Notes on texts that a book has in other words. A text the book itself prints is not among them: its notes stand there already. */
const LINKED = `FROM ${SAME} s CROSS JOIN notes n ON n.target = s.a AND n.deleted = 0 JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0
  JOIN book_texts t ON t.key = s.b AND t.book_id <> n.book_id AND NOT EXISTS (SELECT 1 FROM book_texts x WHERE x.key = n.target AND x.book_id = t.book_id)`;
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
    const linked = new Map((await this.db.all<{ id: number; n: number }>(`SELECT t.book_id AS id, count(DISTINCT n.id) AS n ${LINKED} GROUP BY t.book_id`)).map((r) => [r.id, r.n]));
    const names = await this.#names();
    const with_ = await this.db.all<{ id: string; bookId: number }>(`SELECT id, book_id AS bookId FROM notebooks b WHERE deleted = 0
      AND (EXISTS (SELECT 1 FROM notes n WHERE n.notebook_id = b.id AND n.deleted = 0)
        OR id IN (SELECT j.value FROM notes n, json_each(n.also) j WHERE n.also <> '[]' AND n.deleted = 0)) ORDER BY started_at, id`);
    return rows.map((r) => ({ ...r, linked: r.linked + (linked.get(r.id) ?? 0), title: JSON.parse(r.title) as Title, teachers: [...new Set(with_.filter((b) => b.bookId === r.id).map((b) => names.get(b.id)!))] }));
  }

  /** What each book here is called. */
  async bookNames(): Promise<Map<number, string>> {
    return new Map((await this.db.all<{ id: number; title: string; name: string }>("SELECT id, title, name FROM books")).map((b) => [b.id, plainTitle(JSON.parse(b.title) as Title, b.name)]));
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
    if (!(await sql.get("SELECT 1 FROM parts WHERE book_id = ? AND nth = ?", book.id, nth))) return; // the book was removed while this was on its way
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
    const texts = new Map<string, { name: string; lang: string; text: string; search: string; words: string; verses: string }>();
    for (const { section, unit, title, words, lang } of rowsOf(book)) {
      const key = unit?.key ?? section.key, first = texts.get(key);
      const search = fold(unit ? [...unit.lines, ...unit.translations].map((l) => l.text).join(" ") : `${title.script?.text ?? ""} ${title.roman}`);
      // a text can stand twice in a book: listed as it stands first, like on its own page, and found by either
      if (first) first.search += ` ${search}`;
      else texts.set(key, { name: unit ? textName(unit, kindsOf(unit)) : "Title", lang, text: unit ? ownText(unit).split(" ").slice(0, 40).join(" ") : words.join(" "), search,
        words: unit ? wordings(unit).map((w) => w.join(" ")).join("\n") : "", verses: unit ? versesIn(unit).map((v) => `${v.surah}:${v.from}-${v.to}${v.own ? "=" : ""}`).join(" ") : "" });
    }
    if (fresh) {
      await sql.run("DELETE FROM met WHERE key IN (SELECT key FROM texts WHERE book_id = ?)", book.id); // its wording may be another now
      await sql.run("DELETE FROM texts WHERE book_id = ?", book.id);
    }
    const all = [...texts].map(([key, t]): Value[] => [key, book.id, t.name, t.lang, t.text, t.search, t.words, t.verses]);
    for (let i = 0; i < all.length; i += 100) {
      const some = all.slice(i, i + 100);
      await sql.run(`INSERT OR IGNORE INTO texts (key, book_id, name, lang, text, search, words, verses) VALUES ${some.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`, ...some.flat());
    }
  }
  /** Books that were on the phone before their texts and titles could be searched and listed. */
  async indexOld(): Promise<void> {
    let some = false;
    for (const { id } of await this.db.all<{ id: number }>("SELECT id FROM books WHERE id < ? AND id NOT IN (SELECT book_id FROM texts)", SHAMELA)) {
      const book = await this.book(id);
      if (book) { await this.db.transaction((sql) => this.#index(sql, book)); some = true; }
    }
    for (const { id } of await this.db.all<{ id: number }>("SELECT DISTINCT book_id AS id FROM parts WHERE data IS NOT NULL AND book_id NOT IN (SELECT book_id FROM texts)")) {
      const book = (await this.shamela(id))!, parts = await this.parts(id);
      for (const [nth, p] of parts.entries()) if (p.here) { const sections = (await this.partOf(id, nth))!; await this.db.transaction((sql) => this.#index(sql, { ...book, sections }, false)); some = true; }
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

  /** Everything to study in a book: its own notes, and those written in other books on the same texts. */
  async notesForBook(bookId: number): Promise<Note[]> {
    return [...await this.notesIn(bookId), ...await this.notesElsewhere(bookId)].sort((a, b) => a.createdAt - b.createdAt);
  }
  /**
   * Notes written in other books on texts this one has too, as they are or in other words. `target` is the text in this book, so
   * a note can be here more than once.
   */
  async notesElsewhere(bookId: number): Promise<Note[]> {
    const names = await this.#names();
    const linked = await this.db.all<NoteRow & { here: string }>(`SELECT DISTINCT n.id, n.notebook_id, n.book_id, n.target, n.word_from, n.word_to, n.quote, n.heading, n.body, n.created_at, n.also, t.key AS here
      ${LINKED} WHERE t.book_id = ?`, bookId);
    return [...await this.#notes("AND n.book_id <> ? AND n.target IN (SELECT key FROM book_texts WHERE book_id = ?)", bookId, bookId), ...linked.map((r) => ({ ...toNote(r, names), target: r.here }))].sort((a, b) => a.createdAt - b.createdAt);
  }
  /** What was written in this book, under every teacher: shown while taking notes. */
  async notesIn(bookId: number): Promise<Note[]> { return this.#notes("AND n.book_id = ? ORDER BY n.created_at", bookId); }
  async #notes(which: string, ...params: Value[]): Promise<Note[]> {
    const names = await this.#names();
    return (await this.db.all<NoteRow>(`${NOTE} WHERE n.deleted = 0 ${which}`, ...params)).map((r) => toNote(r, names));
  }
  // --- all notes on one text ---

  /**
   * Every text and title with notes, the one noted last on top, and under it each book it was noted in. Texts that are the same
   * are one, unless they are wanted `apart`. With words `typed` it is the same list, only shorter: a text stays when a note on it
   * has all of them, in the note, its text, the name of its teacher or that of its book.
   */
  async notedTexts(typed = "", apart = false): Promise<NotedText[]> {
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
      const book = books.get(bookId), one: InBook = { bookId, name: book ? plainTitle(book.title, book.name) : null, notes, note: found?.get(target)?.get(bookId) ?? note, at }, there = list.get(target);
      if (there) { there.books.push(one); continue; }
      const title = isSection(target), { name, lang, text } = texts.get(target) ?? { name: title ? "Title" : "Text", lang: !/\p{Script=Arabic}/u.test(heading) ? "en" : title ? "ur" : "ar", text: heading };
      list.set(target, { target, name, lang, text, books: [one], at, asks: false });
    }
    if (apart) return [...list.values()].filter((t) => !found || found.has(t.target));
    const same = new Map<string, string[]>(), ask = new Map<string, string[]>();
    for (const { a, b, open } of await this.db.all<{ a: string; b: string; open: number }>(`SELECT a, b, 0 AS open FROM ${SAME}
      UNION ALL SELECT l.a, l.b, 1 FROM links l WHERE l.verdict = 'ask' AND ${UNANSWERED}`)) { if (!list.has(a) || !list.has(b)) continue; const map = open ? ask : same; map.set(a, [...map.get(a) ?? [], b]); }
    // the newest takes in those that are the same as itself, as its own page does, and they have no row of their own. What is only the same as
    // one of those has: a verse in two hadith does not make them one, and stands under both
    const taken = new Set<string>(), rows: NotedText[] = [];
    for (const text of list.values()) {
      if (taken.has(text.target)) continue;
      const own = same.get(text.target) ?? [], all = [text, ...own.map((t) => list.get(t)!)];
      for (const t of all) taken.add(t.target);
      if (found && !all.some((t) => found.has(t.target))) continue;
      const inBooks = new Map<number, InBook>();
      for (const { books } of all.sort((a, b) => Number(!!found?.has(b.target)) - Number(!!found?.has(a.target)) || b.at - a.at)) for (const b of books) {
        const there = inBooks.get(b.bookId);
        inBooks.set(b.bookId, !there ? b : { ...there, notes: there.notes + b.notes, at: Math.max(there.at, b.at), note: there.note });
      }
      rows.push({ ...text, books: [...inBooks.values()].sort((a, b) => b.at - a.at), asks: (ask.get(text.target) ?? []).some((t) => !own.includes(t)) });
    }
    return rows;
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
    await this.db.transaction((sql) => this.#emptyNotes(sql, bookId));
    this.changed();
  }
  async #emptyNotes(sql: Sql, bookId: number): Promise<void> {
    await sql.run(`UPDATE notes SET deleted = 1, quote = '', heading = '', body = '', search = '', updated_at = ?, dirty = 1
      WHERE book_id = ? AND (deleted = 0 OR body <> '')`, this.#now(), bookId);
    await sql.run("DELETE FROM meta WHERE key IN (?, ?)", `draft:b${bookId}`, `study:${bookId}`);
  }
  /**
   * Takes a book off this phone, and all notes written in it with it. Its teachers go too: a book that has any is fetched again
   * (`missing`). Notes on the same texts that were written in other books stay.
   */
  async removeBook(bookId: number): Promise<void> {
    await this.db.transaction(async (sql) => {
      await this.#emptyNotes(sql, bookId);
      await sql.run("UPDATE notebooks SET deleted = 1, updated_at = ?, dirty = 1 WHERE book_id = ? AND deleted = 0", this.#now(), bookId);
      // what was compared for texts that no other book here has
      const gone = "(SELECT key FROM book_texts t WHERE book_id = ? AND NOT EXISTS (SELECT 1 FROM book_texts o WHERE o.key = t.key AND o.book_id <> t.book_id))";
      await sql.run(`DELETE FROM links WHERE a IN ${gone} OR b IN ${gone}`, bookId, bookId);
      await sql.run(`DELETE FROM met WHERE key IN ${gone}`, bookId);
      for (const table of ["texts", "book_texts", "parts"]) await sql.run(`DELETE FROM ${table} WHERE book_id = ?`, bookId);
      await sql.run("DELETE FROM books WHERE id = ?", bookId);
      await sql.run("DELETE FROM meta WHERE key IN (?, ?) OR key LIKE ?", `place:${bookId}`, `lessons:${bookId}`, `inside:${bookId}:%`);
      if ((await this.recall<Last>("last", sql))?.bookId === bookId) await this.remember("last", null, sql);
    });
    this.changed();
  }
  /**
   * A note is worth more than a book removed without knowing of it: when another phone wrote one meanwhile, its teacher is
   * brought back, and the book follows. Says whether there was any.
   */
  async bringBack(): Promise<boolean> {
    const needed = `deleted = 1 AND id IN (SELECT notebook_id FROM notes WHERE deleted = 0
      UNION SELECT j.value FROM notes n, json_each(n.also) j WHERE n.also <> '[]' AND n.deleted = 0)`;
    if (!(await this.db.get(`SELECT 1 FROM notebooks WHERE ${needed} LIMIT 1`))) return false;
    await this.db.run(`UPDATE notebooks SET deleted = 0, updated_at = max(updated_at + 1, ?), dirty = 1 WHERE ${needed}`, this.#now());
    this.changed();
    return true;
  }

  // --- texts that are the same ---

  #linking: Promise<void> | null = null;
  /**
   * Finds which texts here are the same as those with notes. Only what is new is compared: a text noted for the first time with
   * all texts, and texts that came to the phone since with all noted ones. In small steps, so that the app does not stop meanwhile.
   */
  link(): Promise<void> { return this.#linking ??= this.#link().finally(() => { this.#linking = null; }); }
  async #link(): Promise<void> {
    type Kept = { key: string; book_id: number; words: string; verses: string };
    const wording = (t: Kept): Wording => ({
      key: t.key, versions: t.words ? t.words.split("\n").map((v) => v.split(" ")) : [], verses: t.verses ? t.verses.split(" ").map((v) => { const [surah, from, to] = v.split(/[:=-]/).map(Number); return { surah: surah!, from: from!, to: to!, own: v.endsWith("=") }; }) : [],
    });
    const compared = "(words <> '' OR verses <> '')";
    const fresh = await this.db.all<Kept>(`SELECT key, book_id, words, verses FROM texts WHERE ${compared} AND key NOT IN (SELECT key FROM met) AND key ${HAS_NOTES}`);
    const waiting = !!(await this.db.get("SELECT 1 FROM texts WHERE met <> 1 LIMIT 1"));
    if (!fresh.length && !waiting) return;
    await this.db.run("UPDATE texts SET met = 2 WHERE met = 0"); // what comes from now on stays 0, and waits for the next time
    const old = waiting ? await this.db.all<Kept>("SELECT key, book_id, words, verses FROM texts WHERE key IN (SELECT key FROM met)") : [];
    let any = false, since = Date.now();
    for (const [noted, only] of [[fresh, ""], [old, "AND met = 2"]] as const) {
      if (!noted.length) continue;
      const finder = new Finder(noted.map(wording));
      for (let last: Kept | undefined; ;) {
        const some: Kept[] = await this.db.all<Kept>(`SELECT key, book_id, words, verses FROM texts WHERE (key, book_id) > (?, ?) ${only} ORDER BY key, book_id LIMIT 200`, last?.key ?? "", last?.book_id ?? 0);
        if (!some.length) break;
        const found: (Link & { from: string })[] = [];
        for (const t of some) {
          for (const l of finder.find(wording(t))) found.push({ ...l, from: t.key });
          if (Date.now() - since > 10) { await new Promise((next) => setTimeout(next, 0)); since = Date.now(); } // a finger on the screen comes first
        }
        any ||= found.length > 0;
        if (found.length) await this.db.transaction(async (sql) => {
          for (const { key, from, verdict, share } of found) for (const [a, b] of [[key, from], [from, key]] as const) {
            // two books can print a text in two ways: the better one counts
            await sql.run(`INSERT INTO links (a, b, verdict, share) VALUES (?, ?, ?, ?) ON CONFLICT (a, b) DO UPDATE SET verdict = excluded.verdict, share = excluded.share
              WHERE excluded.verdict = 'same' AND verdict = 'ask' OR excluded.verdict = verdict AND excluded.share > share`, a, b, verdict, share);
          }
        });
        last = some.at(-1);
      }
    }
    await this.db.transaction(async (sql) => {
      for (const { key } of fresh) await sql.run("INSERT OR IGNORE INTO met (key) VALUES (?)", key);
      await sql.run("UPDATE texts SET met = 1 WHERE met = 2");
    });
    if (any) this.changed();
  }
  /** Texts that are the same as this one, the surest first: found by the words or the verse, or put together by a person. What a person said not to be the same is left out. */
  async linksOf(target: string): Promise<Same[]> {
    return (await this.db.all<Link & { own: number }>(`
      SELECT l.b AS key, l.verdict, l.share, 0 AS own FROM links l WHERE l.a = ? AND ${UNANSWERED}
      UNION ALL SELECT CASE WHEN a = ? THEN b ELSE a END, 'same', 1, 1 FROM answers WHERE same = 1 AND ? IN (a, b)
       ORDER BY verdict DESC, share DESC, key`, target, target, target)).map((l) => ({ ...l, own: !!l.own }));
  }
  /** Those of them that have notes. Only of these it is asked whether they are the same. */
  async linkedNotes(target: string): Promise<Same[]> {
    const links = await this.linksOf(target);
    const noted = new Set((await this.db.all<{ key: string }>(`SELECT value AS key FROM json_each(?) WHERE value ${HAS_NOTES}`, JSON.stringify(links.map((l) => l.key)))).map((r) => r.key));
    return links.filter((l) => noted.has(l.key));
  }
  /** What a person says of two texts: the same, not the same, or null to take it back. Gives what was said before, for "Undo". */
  async answer(one: string, other: string, same: boolean | null): Promise<boolean | null> {
    const [a, b] = one < other ? [one, other] : [other, one];
    if (one === other) return null;
    const before = (await this.db.get<{ same: number | null }>("SELECT same FROM answers WHERE a = ? AND b = ?", a, b))?.same ?? null;
    await this.db.run(`INSERT INTO answers (a, b, same, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (a, b) DO UPDATE SET same = excluded.same, updated_at = excluded.updated_at, dirty = 1`, a, b, same === null ? null : same ? 1 : 0, this.#now());
    this.changed();
    return before === null ? null : !!before;
  }

  // --- revising ---

  /** Every text with notes that stands in a book here, with what is known of how it is remembered. */
  async #standing(): Promise<Noted[]> {
    const rows = await this.db.all<{ target: string; oldest: number; newest: number; own: number | null; books: string; stability: number | null; difficulty: number; lastAt: number; dueDay: number; reps: number }>(`
      SELECT n.target, min(n.created_at) AS oldest, max(n.created_at) AS newest, max(CASE WHEN n.book_id = t.book_id THEN t.book_id END) AS own, group_concat(DISTINCT t.book_id) AS books,
             r.stability, r.difficulty, r.last_at AS lastAt, r.due_day AS dueDay, r.reps
        FROM notes n JOIN notebooks b ON b.id = n.notebook_id AND b.deleted = 0 JOIN book_texts t ON t.key = n.target
        LEFT JOIN reviews r ON r.target = n.target AND r.reps > 0
       WHERE n.deleted = 0 GROUP BY n.target`);
    return rows.map(({ target, oldest, newest, own, books, stability, difficulty, lastAt, dueDay, reps }) => {
      const ids = books.split(",").map(Number);
      return { target, oldest, newest, books: ids, bookId: own ?? Math.min(...ids), memory: stability === null ? null : { stability, difficulty, lastAt, dueDay, reps } };
    });
  }
  /** What there is to revise today, in all and in each book. Null while no text has notes. */
  async toRevise(): Promise<Today | null> {
    const all = await this.#standing(), { done, texts, fresh, next } = planOf(all, this.#now());
    if (!all.length) return null;
    const books = new Map<number, BookToday>();
    for (const t of all) for (const id of t.books) {
      const b = books.get(id) ?? { texts: 0, fresh: 0, next: null };
      if (t.memory && (b.next === null || t.memory.dueDay < b.next)) b.next = t.memory.dueDay;
      books.set(id, b);
    }
    for (const t of texts) for (const id of t.books) books.get(id)!.texts++;
    for (const t of fresh) for (const id of t.books) books.get(id)!.fresh++;
    return { done, texts: texts.length, next, books };
  }
  /** The next round, from one book or from all. Never empty while there are notes: with nothing left for today it goes on ahead of time. */
  async round(bookId: number | null): Promise<ToRevise[]> {
    const now = this.#now(), plan = planOf(await this.#standing(), now), mine = (texts: Noted[]) => (bookId === null ? texts : texts.filter((t) => t.books.includes(bookId)));
    return roundOf({ texts: mine(plan.texts), fresh: mine(plan.fresh), later: mine(plan.later) })
      .map((t) => ({ target: t.target, bookId: bookId ?? t.bookId, memory: t.memory, practice: isPractice(t, now) }));
  }
  /** Keeps how a text is remembered after an answer; without an answer that is how it was before, for "Undo". The screens hear of it at the end of the round (`changed`), and so does the backup. */
  async review(target: string, memory: Memory | null, answer: Answer | null): Promise<void> {
    const m = memory ?? { stability: 0, difficulty: 0, lastAt: 0, dueDay: 0, reps: 0 };
    await this.db.transaction(async (sql) => {
      await sql.run(`INSERT INTO reviews (target, stability, difficulty, last_at, due_day, reps, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (target) DO UPDATE SET stability = excluded.stability, difficulty = excluded.difficulty, last_at = excluded.last_at, due_day = excluded.due_day, reps = excluded.reps, updated_at = excluded.updated_at, dirty = 1`,
      target, m.stability, m.difficulty, m.lastAt, m.dueDay, m.reps, this.#now());
      if (answer) await sql.run("INSERT INTO review_log (target, at, grade) VALUES (?, ?, ?)", target, m.lastAt, GRADE[answer]);
      else await sql.run("DELETE FROM review_log WHERE id = (SELECT max(id) FROM review_log WHERE target = ?)", target);
    });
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
