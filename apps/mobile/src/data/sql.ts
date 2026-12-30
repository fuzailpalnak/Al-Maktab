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
