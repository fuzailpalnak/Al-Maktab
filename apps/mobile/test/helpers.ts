import { DatabaseSync } from "node:sqlite";
import { migrate, withLock, type Sql } from "../src/data/sql.ts";
import { Store } from "../src/data/store.ts";
import type { StudyBook, StudyUnit } from "@almaktab/contracts";

export async function freshStore(prefix = "id") {
  const db = new DatabaseSync(":memory:");
  const raw: Sql = {
    exec: async (s) => db.exec(s),
    run: async (s, ...p) => void db.prepare(s).run(...p),
    all: async <T>(s: string, ...p: (string | number | null)[]) => db.prepare(s).all(...p) as T[],
    get: async <T>(s: string, ...p: (string | number | null)[]) => (db.prepare(s).get(...p) as T | undefined) ?? null,
  };
  const locked = withLock(raw);
  await migrate(locked);
  let n = 0, clock = 1_000;
  return new Store(locked, () => `${prefix}-${++n}`, () => ++clock);
}

/** Takes the tables of a phone back to before notes could be about a mentioned text. */
export const UNSAID = "DROP TABLE bookmarks; ALTER TABLE texts DROP COLUMN section; ALTER TABLE notes DROP COLUMN section; DROP TABLE mentioned; DROP INDEX notes_said; ALTER TABLE notes DROP COLUMN said_kind; ALTER TABLE notes DROP COLUMN said_key; ALTER TABLE notes DROP COLUMN said_words; ";

export const unit = (key: string, ...lines: string[]): StudyUnit => ({
  key, lang: "ar", verse: null, page: 1, lines: lines.map((text) => ({ text, quiet: false })), reference: null, translations: [], footnotes: [], books: [],
});
export const book = (id: number, ...units: StudyUnit[]): StudyBook => ({
  id, title: { ur: "کتاب", ar: null, roman: `Book ${id}` }, name: `book ${id}`, author: null, kind: "book", pageCount: 1, edition: 1, hasPdf: false,
  sections: [{ key: `s:${id}:one`, level: 1, title: { ur: "1. باب", ar: null, roman: null }, page: 1, units, lostPages: [] }],
});
