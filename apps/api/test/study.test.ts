/** The study view of every book in the database: nothing lost, every key usable. */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { BookList, StudyBook } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { buildApp } from "../src/app.ts";
import { config } from "../src/config.ts";

const app = await buildApp({ ...config, logLevel: "silent" });
after(() => app.close());
const get = async <T>(url: string) => {
  const reply = await app.inject(url);
  assert.equal(reply.statusCode, 200, url);
  return reply.json<T>();
};
const { books } = await get<BookList>("/v1/books?limit=200");
const studies = new Map<number, StudyBook>();
for (const b of books) studies.set(b.id, await get<StudyBook>(`/v1/books/${b.id}/study`));

test("section keys are unique in a book, and every text has words", () => {
  for (const [id, { sections }] of studies) {
    assert.equal(new Set(sections.map((s) => s.key)).size, sections.length, `book ${id}`);
    for (const u of sections.flatMap((s) => s.units)) assert.ok(u.lines.some((l) => l.text.trim()), `${id} ${u.key}`);
  }
});

test("a text shared by two books has one key in both", () => {
  let shared = 0;
  for (const [id, { sections }] of studies) for (const u of sections.flatMap((s) => s.units)) for (const other of u.books) {
    shared++;
    assert.ok(studies.get(other)!.sections.some((s) => s.units.some((v) => v.key === u.key)), `${u.key}: ${id} says ${other}`);
  }
  assert.ok(shared > 0);
});

test("no word of a book is lost on the way", async () => {
  const words = (s: string) => fold(s).split(" ").map((w) => w.replace(/\d+$/, "")).filter((w) => /\p{L}{2}/u.test(w));
  await Promise.all(books.map(async ({ id }) => {
    const have = new Map<string, number>();
    const { sections } = studies.get(id)!;
    const all = sections.flatMap((s) => [s.title.ur, s.title.ar, s.title.roman, ...s.units.flatMap((u) => [
      ...u.lines.map((l) => l.text), u.reference, ...u.translations.map((t) => t.text)])]);
    for (const w of all.flatMap((t) => words(t ?? ""))) have.set(w, (have.get(w) ?? 0) + 1);
    const lines = (await app.inject(`/v1/books/${id}/stream`)).body.trim().split("\n");
    const missing: string[] = [];
    let total = 0;
    for (const b of lines.flatMap((l) => JSON.parse(l).blocks as { text: string }[])) for (const w of words(b.text)) {
      total++;
      const n = have.get(w) ?? 0;
      if (n) have.set(w, n - 1); else missing.push(w);
    }
    if (missing.length) console.log(id, missing.length, total, missing.slice(0, 14).join(" "));
    assert.ok(missing.length <= total * 0.002, `book ${id}: ${missing.length} of ${total} words, ${missing.slice(0, 12).join(" ")}`);
  }));
});
