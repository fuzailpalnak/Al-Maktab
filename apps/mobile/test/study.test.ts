import assert from "node:assert/strict";
import { test } from "node:test";
import { historyOf, locate, marksOf, notesAt, quoteOf, wordsOf, type Note } from "../src/study/model.ts";
import { titleOf } from "../src/study/names.ts";
import { book, freshStore, unit } from "./helpers.ts";

const amal = unit("t:1", "تَفْتَرِقُ أُمَّتِي عَلَى ثَلَاثٍ وَسَبْعِينَ مِلَّةً", "كُلُّهُمْ فِي النَّارِ إِلَّا مِلَّةً وَاحِدَةً");
// the same hadith as another book prints it: with a narrator, other hamzas, a comma
const ummat = unit("t:1", "عَنْ عَبْدِ اللهِ بْنِ عَمْرٍو قَالَ:", "وَتَفْتَرِقُ اُمَّتِي عَلَى ثَلَاثٍ وَسَبْعِينَ مِلَّةً، كُلُّهُمْ فِي النَّارِ اِلَّا مِلَّةً وَاحِدَةً»");
const at = (from: number, to: number) => ({ from, to, quote: quoteOf(wordsOf(amal), { from, to }) });

test("a note finds its words in another book's printing of the text", () => {
  const words = wordsOf(ummat);
  assert.deepEqual(locate(at(6, 8), wordsOf(amal)), { from: 6, to: 8 });
  const there = locate(at(6, 8), words)!;
  assert.equal(quoteOf(words, there), "كُلُّهُمْ فِي النَّارِ");
  assert.equal(quoteOf(words, locate(at(5, 5), words)!), "مِلَّةً");
  assert.equal(locate(at(5, 5), words)!.from, 11, "the nearer of two equal words");
  assert.equal(locate({ from: 0, to: 0, quote: "الجنة" }, words), null);
});

test("history: the tapped words first, notes on the same words together, then the whole text", () => {
  const note = (id: string, createdAt: number, place: Partial<Note>): Note => ({
    id, notebookId: "x", bookId: 1, target: "t:1", from: null, to: null, quote: "", heading: "", body: id, createdAt, professor: "X", startedAt: 1, ...place });
  const notes = [note("whole", 1, {}), note("word", 2, at(5, 5)), note("part", 3, at(3, 6)), note("word again", 4, at(5, 5))];
  const words = wordsOf(amal);
  assert.deepEqual(historyOf(notes, words, 5).map((g) => g.notes.map((n) => n.id)), [["word", "word again"], ["part"], ["whole"]]);
  assert.deepEqual(historyOf(notes, words, null).map((g) => g.notes[0]!.id), ["whole", "part", "word"]);
  assert.deepEqual(notesAt(notes, words, 5).map((n) => n.id), ["word again", "word", "part"]);
  const marks = marksOf(notes, words);
  assert.ok(marks.whole && marks.words[4] && !marks.words[7]);
});

test("titles: the printed number stands apart", () => {
  assert.deepEqual(titleOf({ ur: "۱۰. عمل کے لیے", ar: null, roman: "10. 'Amal ke liye" }), { no: "10", script: { text: "عمل کے لیے", lang: "ur" }, roman: "'Amal ke liye" });
});

test("studying a book gathers every professor, and other books on the same text; writing shows one notebook", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal, unit("p:5:a", "نص آخر")));
  await store.saveBook(book(11, ummat));
  const x = await store.start(5, "Professor X"), z = await store.start(5, " Professor Z "), y = await store.start(11, "Professor Y");
  const add = (notebookId: string, target: string, body: string) => store.addNote({ notebookId, target, from: null, to: null, quote: "", heading: "h", body });
  await add(x, "t:1", "one"); await add(z, "t:1", "two"); await add(z, "p:5:a", "three"); await add(y, "t:1", "four");
  assert.deepEqual((await store.notesForBook(5)).map((n) => n.body), ["one", "two", "three", "four"]);
  assert.deepEqual((await store.notesForBook(11)).map((n) => n.body), ["one", "two", "four"]);
  assert.deepEqual((await store.notesIn(z)).map((n) => n.body), ["two", "three"]);
  const [ummatShelf, amalShelf] = await store.shelf();
  assert.deepEqual([amalShelf!.notes, amalShelf!.professors, amalShelf!.linked], [3, 2, 1]);
  assert.deepEqual([ummatShelf!.notes, ummatShelf!.linked], [1, 2]);
  assert.deepEqual(await store.professors(), ["Professor Y", "Professor Z", "Professor X"]);
});

test("notes are found by Arabic without harakat and by their own words, and come back after deleting", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  const nb = await store.start(5, "X");
  const id = await store.addNote({ notebookId: nb, target: "t:1", ...at(5, 5), heading: "h", body: "Compare with firqah" });
  assert.equal((await store.search("ملة")).length, 1);
  assert.equal((await store.search("FIRQAH compare")).length, 1);
  assert.equal((await store.search("100%")).length, 0);
  await store.editNote(id, "changed");
  assert.equal((await store.search("firqah")).length, 0);
  await store.setDeleted(id, true);
  assert.equal((await store.notesIn(nb)).length, 0);
  await store.setDeleted(id, false);
  assert.equal((await store.notesIn(nb))[0]!.body, "changed");
});

test("a new edition of a book keeps its notes", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  const nb = await store.start(5, "X");
  await store.addNote({ notebookId: nb, target: "t:1", ...at(6, 8), heading: "h", body: "kept" });
  await store.saveBook({ ...book(5, unit("p:5:new", "جديد"), ummat), edition: 2 });
  const [note] = await store.notesForBook(5);
  assert.equal(quoteOf(wordsOf(ummat), locate(note!, wordsOf(ummat))!), "كُلُّهُمْ فِي النَّارِ");
});

test("a round of revision: what was never remembered first, then the longest ago; one text of two books once", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal, unit("p:5:a", "نص"), unit("p:5:b", "نص")));
  await store.saveBook(book(11, ummat));
  const x = await store.start(5, "X"), y = await store.start(11, "Y");
  const add = (notebookId: string, target: string) => store.addNote({ notebookId, target, from: null, to: null, quote: "", heading: "h", body: "b" });
  await add(x, "t:1"); await add(y, "t:1"); await add(x, "p:5:a"); const gone = await add(x, "p:5:b"); await add(x, "p:5:not-in-the-book");
  const targets = async (id: number | null) => (await store.round(id)).map((r) => r.target);
  assert.deepEqual(await targets(null), ["t:1", "p:5:a", "p:5:b"]);
  await store.remembered("t:1"); await store.remembered("p:5:a");
  assert.deepEqual(await targets(5), ["p:5:b", "t:1", "p:5:a"]);
  assert.deepEqual((await store.round(11)).map((r) => r.bookId), [11]);
  await store.remembered("t:1"); await store.setDeleted(gone, true);
  assert.deepEqual(await targets(null), ["p:5:a", "t:1"]);
  assert.equal((await store.round(null, 1)).length, 1);
  const { all, books } = await store.toRevise();
  assert.deepEqual([all, books.get(5), books.get(11)], [2, 2, 1]);
});

test("going on: the book open last and its notebook, else the newest book", async () => {
  const store = await freshStore();
  assert.equal(await store.resume(), null);
  await store.saveBook(book(5, amal)); await store.saveBook(book(11, ummat));
  assert.deepEqual([(await store.resume())!.book.id, (await store.resume())!.notebook], [11, null]);
  const x = await store.start(5, "X"); await store.start(5, "Z");
  await store.remember("last", { bookId: 5, notebookId: x, no: "2" });
  const next = (await store.resume())!;
  assert.deepEqual([next.book.id, next.notebook!.professor, next.no], [5, "X", "2"]);
  await store.remember("last", { bookId: 5, notebookId: null, no: "3" });
  assert.equal((await store.resume())!.notebook!.professor, "Z", "after studying, the latest professor");
  await store.start(7, "Y");
  assert.deepEqual(await store.missing(), [7]);
});

test("36,500 notes, ten a day for ten years, still open at once", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, ...Array.from({ length: 300 }, (_, i) => unit(`t:${i}`, "نص"))));
  const nb = await store.start(5, "X");
  await store.db.exec(`WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM i WHERE n < 36500)
    INSERT INTO notes (id, notebook_id, book_id, target, quote, heading, body, search, created_at, updated_at)
    SELECT 'n' || n, '${nb}', CASE WHEN n % 40 = 0 THEN 5 ELSE 6 END, 't:' || (n % 12000), '', '', 'body', 'some words of a note ' || n, n, n FROM i`);
  const timed = async (what: string, task: () => Promise<unknown>, most: number) => {
    const from = performance.now(); await task(); const ms = performance.now() - from;
    assert.ok(ms < most, `${what} took ${ms.toFixed()} ms`);
  };
  await timed("a book's notes", () => store.notesForBook(5), 100);
  await timed("search", () => store.search("words 36499"), 200);
  await timed("a round of revision", () => store.round(null), 300);
  await timed("the shelf", () => store.shelf(), 200);
});
