/** The little of a database the app needs, so that the same code runs on the phone and in the tests. */
export type Value = string | number | null;
export interface Sql {
  exec(source: string): Promise<void>;
  run(source: string, ...params: Value[]): Promise<void>;
  all<T>(source: string, ...params: Value[]): Promise<T[]>;
  get<T>(source: string, ...params: Value[]): Promise<T | null>;
}
export interface Database extends Sql {
  /** All of it or nothing. Other writes wait, so none gets caught in a transaction that is undone. */
  transaction<T>(task: (sql: Sql) => Promise<T>): Promise<T>;
}

export function withLock(raw: Sql): Database {
  let last: Promise<unknown> = Promise.resolve();
  const next = <T>(task: () => Promise<T>): Promise<T> => {
    const mine = last.then(task, task);
    last = mine.catch(() => undefined);
    return mine;
  };
  return {
    exec: (s) => next(() => raw.exec(s)),
    run: (s, ...p) => next(() => raw.run(s, ...p)),
    all: (s, ...p) => next(() => raw.all(s, ...p)),
    get: (s, ...p) => next(() => raw.get(s, ...p)),
    transaction: (task) => next(async () => {
      await raw.exec("BEGIN IMMEDIATE");
      try {
        const result = await task(raw);
        await raw.exec("COMMIT");
        return result;
      } catch (error) {
        await raw.exec("ROLLBACK");
        throw error;
      }
    }),
  };
}

/** Each entry runs once, in order; never change one that has been released. */
const MIGRATIONS = [`
  CREATE TABLE books (
    id INTEGER PRIMARY KEY, edition INTEGER NOT NULL, title TEXT NOT NULL, name TEXT NOT NULL, author TEXT,
    added_at INTEGER NOT NULL, data TEXT NOT NULL              -- the whole StudyBook, for reading offline
  );
  CREATE TABLE book_texts (                                    -- which books print a text or have a section
    key TEXT NOT NULL, book_id INTEGER NOT NULL, PRIMARY KEY (key, book_id)
  ) WITHOUT ROWID;
  CREATE INDEX book_texts_book ON book_texts (book_id);

  -- rev: the server's count at the last sync, 0 = never sent. dirty: changed here since.
  CREATE TABLE notebooks (
    id TEXT PRIMARY KEY, book_id INTEGER NOT NULL, professor TEXT NOT NULL, started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX notebooks_book ON notebooks (book_id);
  CREATE TABLE notes (
    id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL, book_id INTEGER NOT NULL, target TEXT NOT NULL,
    word_from INTEGER, word_to INTEGER, quote TEXT NOT NULL, heading TEXT NOT NULL, body TEXT NOT NULL,
    search TEXT NOT NULL,                                      -- folded, for finding
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX notes_target ON notes (target);
  CREATE INDEX notes_notebook ON notes (notebook_id);
  CREATE INDEX notes_created ON notes (created_at);
  CREATE INDEX notes_dirty ON notes (id) WHERE dirty = 1;
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`, `
  -- when a text was last remembered while revising; only on this phone
  CREATE TABLE reviews (target TEXT PRIMARY KEY, known_at INTEGER NOT NULL) WITHOUT ROWID;
`, `
  -- the texts of the books, folded, for finding them; made again from books.data whenever a book is saved
  CREATE TABLE passages (
    book_id INTEGER NOT NULL, at INTEGER NOT NULL, row TEXT NOT NULL, no TEXT NOT NULL, lang TEXT NOT NULL,
    text TEXT NOT NULL, search TEXT NOT NULL, PRIMARY KEY (book_id, at)
  );
`, `
  -- what each text is and how it begins, to list the noted ones without opening their books; made together with passages
  CREATE TABLE texts (
    key TEXT NOT NULL, book_id INTEGER NOT NULL, kinds TEXT NOT NULL, name TEXT NOT NULL, lang TEXT NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY (key, book_id)
  ) WITHOUT ROWID;
  CREATE INDEX texts_book ON texts (book_id);
  DELETE FROM passages;                                        -- so that both are made for the books already here
`, `
  -- one note under several teachers: the ids of the notebooks it stands in besides its own, as a JSON list
  ALTER TABLE notes ADD COLUMN also TEXT NOT NULL DEFAULT '[]';
  CREATE INDEX notes_also ON notes (id) WHERE also <> '[]';
  -- what is being written is kept by book now, with whom it is under
  INSERT OR IGNORE INTO meta (key, value)
    SELECT 'draft:b' || b.book_id, json_set(m.value, '$.who', json_array(b.id))
      FROM meta m JOIN notebooks b ON m.key = 'draft:' || b.id ORDER BY b.started_at DESC;
`, `
  -- titles are listed among the noted texts too, and a search looks only at what has notes: one table does for both
  DROP TABLE passages;
  DROP TABLE texts;                                            -- made again from books.data for the books already here
  CREATE TABLE texts (
    key TEXT NOT NULL, book_id INTEGER NOT NULL, name TEXT NOT NULL, lang TEXT NOT NULL, text TEXT NOT NULL,
    search TEXT NOT NULL,                                      -- all of it and its translations, folded
    PRIMARY KEY (key, book_id)
  ) WITHOUT ROWID;
  CREATE INDEX texts_book ON texts (book_id);
  DELETE FROM meta WHERE key = 'searched';
`, `
  -- books of Shamela stand here part by part: books.data has only what they are and their contents. data is NULL until the part was fetched
  CREATE TABLE parts (
    book_id INTEGER NOT NULL, nth INTEGER NOT NULL, page INTEGER NOT NULL, page_end INTEGER NOT NULL, data TEXT, PRIMARY KEY (book_id, nth)
  );
  ALTER TABLE book_texts ADD COLUMN part INTEGER NOT NULL DEFAULT 0;   -- the part it stands in; 0 in books of our own library
`, `
  -- which texts are the same in other words or in other books (src/study/links.ts). All made on this phone but the answers
  DROP TABLE texts;                                            -- made again for the books already here
  CREATE TABLE texts (
    key TEXT NOT NULL, book_id INTEGER NOT NULL, name TEXT NOT NULL, lang TEXT NOT NULL, text TEXT NOT NULL,
    search TEXT NOT NULL,                                      -- all of it and its translations, folded
    words TEXT NOT NULL,                                       -- its Arabic as it is compared, a line for each version
    verses TEXT NOT NULL,                                      -- those it quotes, such as 2:255-255 2:285-286; with = when it is that verse
    met INTEGER NOT NULL DEFAULT 0,                            -- 1: compared with every text in the table met; 2: being compared
    PRIMARY KEY (key, book_id)
  ) WITHOUT ROWID;
  CREATE INDEX texts_book ON texts (book_id);
  CREATE INDEX texts_new ON texts (key) WHERE met <> 1;
  CREATE TABLE met (key TEXT PRIMARY KEY) WITHOUT ROWID;       -- texts with notes that were compared with all texts here
  CREATE TABLE links (                                         -- each pair stands here twice, once from either side
    a TEXT NOT NULL, b TEXT NOT NULL, verdict TEXT NOT NULL, share REAL NOT NULL, PRIMARY KEY (a, b)
  ) WITHOUT ROWID;
  CREATE TABLE answers (                                       -- what a person said of two texts, a before b; same = 0: they are not
    a TEXT NOT NULL, b TEXT NOT NULL, same INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (a, b)
  ) WITHOUT ROWID;
`, `
  DELETE FROM texts; DELETE FROM met; DELETE FROM links;       -- made again: verses are known by their words now
`, `
  -- answers are backed up like notes. same: 1 they are, 0 they are not, NULL taken back
  ALTER TABLE answers RENAME TO answers_before;
  CREATE TABLE answers (
    a TEXT NOT NULL, b TEXT NOT NULL, same INTEGER, updated_at INTEGER NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (a, b)
  ) WITHOUT ROWID;
  INSERT INTO answers (a, b, same, updated_at) SELECT a, b, same, updated_at FROM answers_before;
  DROP TABLE answers_before;
  CREATE INDEX answers_b ON answers (b);
  DELETE FROM texts;                                           -- made again: more texts are known to be hadith
  DELETE FROM meta WHERE key = 'since';                        -- asks the server for all once more: an older app passed over answers
`, `
  -- how well each text is remembered and when it comes back (src/study/schedule.ts); backed up like notes. due_day counts
  -- days from 1970. reps = 0: the only answer was taken back, as if it had never been asked
  ALTER TABLE reviews RENAME TO reviews_before;
  CREATE TABLE reviews (
    target TEXT PRIMARY KEY, stability REAL NOT NULL, difficulty REAL NOT NULL, last_at INTEGER NOT NULL, due_day INTEGER NOT NULL, reps INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1
  ) WITHOUT ROWID;
  -- every answer, only on this phone: 1 forgot, 2 with effort, 3 knew it. From these the schedule could be fitted to the person one day
  CREATE TABLE review_log (id INTEGER PRIMARY KEY, target TEXT NOT NULL, at INTEGER NOT NULL, grade INTEGER NOT NULL);
  CREATE INDEX review_log_target ON review_log (target);
  -- what was remembered before counts as one first "I knew it": the numbers FSRS begins with, and three days
  INSERT INTO reviews (target, stability, difficulty, last_at, due_day, reps, updated_at)
    SELECT target, 2.3065, 2.11810397, known_at, CAST(julianday(date(known_at / 1000, 'unixepoch', 'localtime')) - 2440587.5 AS INTEGER) + 3, 1, known_at FROM reviews_before;
  INSERT INTO review_log (target, at, grade) SELECT target, known_at, 3 FROM reviews_before;
  DROP TABLE reviews_before;
  DELETE FROM meta WHERE key = 'since';                        -- asks the server for all once more: an older app passed over them
`, `
  -- a note can be about a verse, hadith or saying that was mentioned at its place in the book (src/study/said.ts). All NULL for the others.
  -- said_key NULL: still to be chosen; 'own': only the words that were typed
  ALTER TABLE notes ADD COLUMN said_kind TEXT;
  ALTER TABLE notes ADD COLUMN said_key TEXT;
  ALTER TABLE notes ADD COLUMN said_words TEXT;
  CREATE INDEX notes_said ON notes (said_key) WHERE said_kind IS NOT NULL;
  -- what stands at these keys; only on this phone, and found again on another. Listed in texts too, under book 0, so that it is linked like any text
  CREATE TABLE mentioned (key TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, author TEXT, ref TEXT, text TEXT NOT NULL) WITHOUT ROWID;
  DELETE FROM meta WHERE key = 'since';                        -- asks the server for all once more: an older app passed over them
`, `
  -- where a note was written, only on this phone: a text can stand in a book twice. NULL when that is not known, '' on pages without a title
  ALTER TABLE notes ADD COLUMN section TEXT;
  -- places in a book to come back to, only on this phone. heading and text are kept for the list, as a part of a long book may not be here
  CREATE TABLE bookmarks (
    book_id INTEGER NOT NULL, row TEXT NOT NULL, section TEXT NOT NULL, target TEXT NOT NULL, page INTEGER NOT NULL,
    heading TEXT NOT NULL, heading_lang TEXT NOT NULL, text TEXT NOT NULL, lang TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY (book_id, row)
  ) WITHOUT ROWID;
  ALTER TABLE texts ADD COLUMN section TEXT NOT NULL DEFAULT '';  -- the key of the title it stands under, itself for a title
  DELETE FROM texts;                                           -- made again for the books already here
`];

export async function migrate(db: Database): Promise<void> {
  const { user_version: done } = (await db.get<{ user_version: number }>("PRAGMA user_version"))!;
  for (let i = done; i < MIGRATIONS.length; i++) {
    await db.transaction(async (sql) => {
      await sql.exec(MIGRATIONS[i]!);
      await sql.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}
