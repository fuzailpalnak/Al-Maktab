import assert from "node:assert/strict";
import { test } from "node:test";
import { breaksOf, byPlace, byTarget, depthsOf, historyOf, isReference, kindsOf, locate, marksOf, notesAt, originOf, quoteOf, rowsOf, shownRows, stopsOf, subtitleOf, wordsOf, type Note } from "../src/study/model.ts";
import { stamp, textName, titleOf, under, when } from "../src/study/names.ts";
import { migrate } from "../src/data/sql.ts";
import { Store } from "../src/data/store.ts";
import { book, freshStore, unit, UNSAID } from "./helpers.ts";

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
    id, notebooks: ["x"], bookId: 1, target: "t:1", from: null, to: null, quote: "", heading: "", body: id, createdAt, teachers: ["X"], said: null, place: null, ...place });
  const notes = [note("whole", 1, {}), note("word", 2, at(5, 5)), note("part", 3, at(3, 6)), note("word again", 4, at(5, 5))];
  const words = wordsOf(amal);
  assert.deepEqual(historyOf(notes, words, 5).map((g) => g.notes.map((n) => n.id)), [["word", "word again"], ["part"], ["whole"]]);
  assert.deepEqual(historyOf(notes, words, null).map((g) => g.notes[0]!.id), ["whole", "part", "word"]);
  assert.deepEqual(notesAt(notes, words, 5).map((n) => n.id), ["word again", "word", "part"]);
  assert.deepEqual(breaksOf([note("a", 1, at(1, 1)), note("b", 2, at(2, 3))], words).slice(0, 6), [false, true, true, false, true, false]);
  const marks = marksOf(notes, words);
  assert.ok(marks.whole && marks.words[4] && !marks.words[7]);
});

test("titles: the printed number stands apart", () => {
  assert.deepEqual(titleOf({ ur: "۱۰. عمل کے لیے", ar: null, roman: "10. 'Amal ke liye" }), { no: "10", script: { text: "عمل کے لیے", lang: "ur" }, roman: "'Amal ke liye" });
});

test("studying a book gathers every professor, and other books on the same text; writing shows those of the book", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal, unit("p:5:a", "نص آخر")));
  await store.saveBook(book(11, ummat));
  const x = await store.start(5, "Professor X"), z = await store.start(5, " Professor Z "), y = await store.start(11, "Professor Y");
  const add = (notebook: string, target: string, body: string) => store.addNote({ notebooks: [notebook], target, from: null, to: null, quote: "", heading: "h", body });
  await add(x, "t:1", "one"); await add(z, "t:1", "two"); await add(z, "p:5:a", "three"); await add(y, "t:1", "four");
  assert.deepEqual((await store.notesForBook(5)).map((n) => n.body), ["one", "two", "three", "four"]);
  assert.deepEqual((await store.notesForBook(11)).map((n) => n.body), ["one", "two", "four"]);
  assert.deepEqual((await store.notesIn(5)).map((n) => n.body), ["one", "two", "three"]);
  const [ummatShelf, amalShelf] = await store.shelf();
  assert.deepEqual([amalShelf!.notes, amalShelf!.teachers, amalShelf!.linked], [3, ["Professor X", "Professor Z"], 1]);
  assert.deepEqual([ummatShelf!.notes, ummatShelf!.linked], [1, 2]);
});

test("notes are found by Arabic without harakat and by their own words, and come back after deleting", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  const nb = await store.start(5, "X");
  const id = await store.addNote({ notebooks: [nb], target: "t:1", ...at(5, 5), heading: "h", body: "Compare with firqah" });
  const found = async (typed: string) => (await store.notedTexts(typed)).length;
  assert.deepEqual([await found("ملة"), await found("FIRQAH compare"), await found("nothing like it")], [1, 1, 0]);
  await store.editNote(id, "changed");
  assert.equal(await found("firqah"), 0);
  await store.setDeleted(id, true);
  assert.equal((await store.notesIn(5)).length, 0);
  await store.setDeleted(id, false);
  assert.equal((await store.notesIn(5))[0]!.body, "changed");
});

test("a new edition of a book keeps its notes", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  const nb = await store.start(5, "X");
  await store.addNote({ notebooks: [nb], target: "t:1", ...at(6, 8), heading: "h", body: "kept" });
  await store.saveBook({ ...book(5, unit("p:5:new", "جديد"), ummat), edition: 2 });
  const [note] = await store.notesForBook(5);
  assert.equal(quoteOf(wordsOf(ummat), locate(note!, wordsOf(ummat))!), "كُلُّهُمْ فِي النَّارِ");
});

test("going on: the book open last, else the newest book", async () => {
  const store = await freshStore();
  assert.equal(await store.resume(), null);
  await store.saveBook(book(5, amal)); await store.saveBook(book(11, ummat));
  assert.equal((await store.resume())!.book.id, 11);
  await store.remember("last", { bookId: 5, far: 0.5 });
  const next = (await store.resume())!;
  assert.deepEqual([next.book.id, next.far], [5, 0.5]);
  await store.start(7, "Y");
  assert.deepEqual(await store.missing(), [7]);
});

test("an open book goes on under its teacher for a while, and asks again when the lesson is over, even with one teacher", async () => {
  let now = new Date(2026, 11, 29, 10).getTime(), n = 0;
  const { db } = await freshStore(), store = new Store(db, () => `n${++n}`, () => now), hour = 3_600_000;
  await store.saveBook(book(5, amal));
  assert.equal(await store.lesson(5), null, "nobody yet");
  const b = await store.start(5, "Ustadh Bilal");
  assert.equal(await store.lesson(5), null, "the only one, but no lesson yet");
  await store.inLesson(5, b);
  assert.equal(await store.lesson(5), b);
  now += 24 * hour; assert.equal(await store.lesson(5), null, "the only one, a day later");
  now -= 24 * hour - 1; const m = await store.start(5, "Ustadha Maryam");
  assert.equal(await store.lesson(5), b, "a second one does not end the lesson");
  await store.inLesson(5, b);
  now += 2 * hour; assert.equal(await store.lesson(5), b, "only away for a while");
  now += 2 * hour; assert.equal(await store.lesson(5), null, "hours later");
  now = new Date(2026, 11, 29, 23, 30).getTime(); await store.inLesson(5, m);
  assert.equal((await store.teachers(5))[0]!.name, "Ustadha Maryam", "the last lesson's first");
  now += hour; assert.equal(await store.lesson(5), null, "the next day");
});

test("one note under several teachers, from the first one to none left out", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal)); await store.saveBook(book(11, ummat));
  const b = await store.start(5, "Ustadh Bilal"), m = await store.start(5, "Ustadha Maryam"), y = await store.start(5, "Sheikh Yusuf");
  assert.equal(await store.start(5, "  ustadh   BILAL "), b, "the same name, however it is typed");
  const id = await store.addNote({ notebooks: [b, m], target: "t:1", ...at(5, 5), heading: "h", body: "shared" });
  const [note] = await store.notesIn(5);
  assert.deepEqual([note!.notebooks, note!.teachers], [[b, m], ["Ustadh Bilal", "Ustadha Maryam"]]);
  await store.setNotebooks(id, [b, m, y]);
  const [after] = await store.notesIn(5);
  assert.deepEqual([after!.teachers.length, after!.createdAt], [3, note!.createdAt], "when it was written stays");
  const counts = async () => Object.fromEntries((await store.teachers(5)).map((t) => [t.name, t.notes]));
  assert.deepEqual(await counts(), { "Ustadh Bilal": 1, "Ustadha Maryam": 1, "Sheikh Yusuf": 1 });
  assert.equal((await store.shelf()).find((k) => k.id === 5)!.notes, 1, "still one note");
  await store.setNotebooks(id, [m]);
  assert.deepEqual((await store.shelf()).find((k) => k.id === 5)!.teachers, ["Ustadha Maryam"]);
  await store.setNotebooks(id, []);
  assert.deepEqual((await store.notesOn("t:1"))[0]!.teachers, ["Ustadha Maryam"], "never without a teacher");
  assert.deepEqual((await store.notesForBook(11))[0]!.teachers, ["Ustadha Maryam"], "also seen from another book");
});

test("notes from before keep their teacher, two notebooks under one name are one teacher, and what was being typed is kept", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  await store.db.exec(`${UNSAID}DROP TABLE review_log; DROP TABLE reviews; CREATE TABLE reviews (target TEXT PRIMARY KEY, known_at INTEGER NOT NULL) WITHOUT ROWID; DROP TABLE answers; DROP TABLE links; DROP TABLE met; DROP TABLE parts; ALTER TABLE book_texts DROP COLUMN part; CREATE TABLE passages (book_id INTEGER); DROP INDEX notes_also; ALTER TABLE notes DROP COLUMN also; PRAGMA user_version = 4;
    INSERT INTO notebooks (id, book_id, professor, started_at, updated_at) VALUES ('old', 5, 'Ustadh Bilal', 1, 1), ('new', 5, 'Ustadh Bilal', 2, 2), ('m', 5, 'Ustadha Maryam', 3, 3);
    INSERT INTO notes (id, notebook_id, book_id, target, quote, heading, body, search, created_at, updated_at) VALUES ('1', 'old', 5, 't:1', '', '', 'one', 'one', 10, 10), ('2', 'new', 5, 't:1', '', '', 'two', 'two', 20, 20);
    INSERT INTO meta (key, value) VALUES ('draft:new', '{"target":"t:1","row":"s:5:one/0","from":null,"to":null,"editing":null,"body":"half a no"}')`);
  await migrate(store.db);
  assert.deepEqual((await store.notesIn(5)).map((n) => [n.body, n.teachers]), [["one", ["Ustadh Bilal"]], ["two", ["Ustadh Bilal"]]]);
  assert.deepEqual((await store.teachers(5)).map((t) => [t.name, t.id, t.notes]), [["Ustadh Bilal", "new", 2], ["Ustadha Maryam", "m", 0]]);
  assert.deepEqual(await store.recall("draft:b5"), { target: "t:1", row: "s:5:one/0", from: null, to: null, editing: null, body: "half a no", who: ["new"] });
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
  await timed("notes while writing", () => store.notesIn(5), 150);
  await timed("the teachers", () => store.teachers(5), 200);
  await timed("a book's notes", () => store.notesForBook(5), 100);
  await timed("all noted texts", () => store.notedTexts(), 400);
  await timed("a search in them", () => store.notedTexts("words 36499"), 400);
  await timed("a round of revision", () => store.round(null), 300);
  await timed("what there is for today", () => store.toRevise(), 300);
  await timed("the shelf", () => store.shelf(), 200);
});

test("a search is the same list, only shorter: by the note, its text, a teacher or a book", async () => {
  const store = await freshStore();
  const told = { ...unit("t:9", "قَالَ:", "الصَّلَاةُ نُورٌ"), translations: [{ lang: "en" as const, text: "Namaaz noor hai." }] };
  told.lines[0]!.quiet = true;
  const named = { ...book(11, ummat), title: { ur: "اصولِ ہدایت", ar: null, roman: "Usool-e-Hidaayat" } };
  await store.saveBook(book(5, amal, told)); await store.saveBook(named);
  const b = await store.start(5, "Ustadh Bilal"), m = await store.start(5, "Ustadha Maryam"), y = await store.start(11, "Sheikh Yusuf");
  const add = (notebooks: string[], target: string, body: string) => store.addNote({ notebooks, target, from: null, to: null, quote: "", heading: "h", body });
  await add([b], "t:1", "A close friend"); await add([b, m], "t:1", "The sects"); await add([y], "t:1", "One path"); await add([b], "t:9", "Light of the heart"); await add([m], "s:5:one", "On the title");
  const all = await store.notedTexts(), found = async (typed: string) => (await store.notedTexts(typed)).map((t) => t.target);
  assert.deepEqual(all.map((t) => [t.target, t.name]), [["s:5:one", "Title"], ["t:9", "Saying"], ["t:1", "Saying"]]);
  assert.deepEqual(all[2]!.books.map(({ at: _, ...b }) => b), [{ bookId: 11, name: "Usool-e-Hidaayat", notes: 1, note: "One path", said: false }, { bookId: 5, name: "Book 5", notes: 2, note: "The sects", said: false }], "every book by name, the one noted in last first");
  assert.equal(all[1]!.text, "الصَّلَاةُ نُورٌ", "shown by its text, not by the words that introduce it");
  const [friend] = await store.notedTexts("FRIEND");
  assert.deepEqual([friend!.target, friend!.at, friend!.books.map((x) => x.note)], ["t:1", all[2]!.at, ["One path", "A close friend"]], "the same row, with the note that was meant");
  assert.deepEqual([await found("الصلاة"), await found("namaaz"), await found("ملة"), await found("باب")], [["t:9"], ["t:9"], ["t:1"], ["s:5:one"]]);
  assert.deepEqual([await found("maryam"), await found("usool"), await found("ہدایت")], [["s:5:one", "t:1"], ["t:1"], ["t:1"]], "also a second teacher, and a book by either name");
  assert.deepEqual([await found("bilal light"), await found("bilal title"), await found("yusuf friend"), await found("100%"), (await found(" ")).length], [["t:9"], [], [], [], 3], "all words in one note");
  await store.saveBook({ ...book(5, unit("p:5:new", "جديد")), edition: 2 });
  assert.deepEqual(await found("الصلاة"), [], "a new edition replaces the old texts");
});

test("a text that stands twice in a book is listed as its page shows it, and found by either", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, unit("t:1", "الْحَدِيثُ كُلُّهُ"), unit("t:1", "بَعْضُهُ")));
  await store.addNote({ notebooks: [await store.start(5, "X")], target: "t:1", from: null, to: null, quote: "", heading: "h", body: "b" });
  assert.equal((await store.notedTexts())[0]!.text, (await store.textOf("t:1"))!.words.join(" "));
  assert.deepEqual([(await store.notedTexts("الحديث")).length, (await store.notedTexts("بعضه")).length], [1, 1]);
});

test("deleting the notes of a book leaves no word of them, and nothing else is touched", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal)); await store.saveBook(book(11, ummat));
  const b = await store.start(5, "Ustadh Bilal"), m = await store.start(5, "Ustadha Maryam"), y = await store.start(11, "Y");
  const add = (notebook: string, body: string) => store.addNote({ notebooks: [notebook], target: "t:1", ...at(5, 5), heading: "h", body });
  await add(b, "one"); await add(m, "two"); await add(y, "in another book"); await store.setDeleted(await add(b, "deleted before"), true);
  await store.remember("draft:b5", { body: "half a no" }); await store.remember("draft:b11", { body: "other" });
  await store.deleteNotesIn(5);
  assert.deepEqual((await store.notesOn("t:1")).map((n) => n.body), ["in another book"]);
  const left = await store.db.all<{ deleted: number; dirty: number; words: string }>("SELECT deleted, dirty, quote || heading || body || search AS words FROM notes WHERE book_id = 5");
  assert.deepEqual(left.map((n) => [n.deleted, n.dirty, n.words]), [[1, 1, ""], [1, 1, ""], [1, 1, ""]]);
  assert.deepEqual([await store.recall("draft:b5"), await store.recall("draft:b11")], [null, { body: "other" }]);
  const shelf = await store.shelf(), five = shelf.find((k) => k.id === 5)!;
  assert.deepEqual([shelf.length, five.notes, five.teachers, five.linked], [2, 0, [], 1], "the book stays");
  assert.deepEqual((await store.teachers(5)).map((t) => t.name).sort(), ["Ustadh Bilal", "Ustadha Maryam"], "and so do its teachers");
});

test("a Roman title printed under the title belongs to it", () => {
  const roman = (text: string) => ({ ...unit("p:3:x", text), lang: "en" as const });
  const [section] = book(3, roman("1. Ikhlaas e Niyyat"), amal).sections;
  assert.deepEqual(subtitleOf(section!), { key: "p:3:x", text: "Ikhlaas e Niyyat" });
  assert.equal(subtitleOf(book(3, roman("2. Something else")).sections[0]!), null, "another number");
  assert.equal(subtitleOf(book(3, roman("Ikhlaas")).sections[0]!), null, "no number");
  assert.equal(subtitleOf(book(3, amal).sections[0]!), null);
});

test("words of a title are noted like those of a text, and the first pages go by the book's name", async () => {
  const store = await freshStore(), made = book(5, amal);
  made.sections[0]!.title.ur = "1. علم کی زکاة";
  made.sections.unshift({ key: "s:5:start", level: 1, title: { ur: null, ar: null, roman: null }, page: 1, units: [unit("p:5:cover", "کتاب"), { ...unit("p:5:a", "نص"), page: 3 }], lostPages: [] });
  await store.saveBook(made);
  const rows = rowsOf(made), title = rows.find((r) => r.key === "s:5:one")!;
  assert.deepEqual(title.words, ["علم", "کی", "زکاة"]);
  assert.deepEqual([rows[0]!.title.roman, rows.map((r) => r.cover)], ["Book 5", [false, true, false, false, false]]);
  await store.addNote({ notebooks: [await store.start(5, "X")], target: "s:5:one", from: 2, to: 2, quote: "زکاة", heading: "h", body: "b" });
  const [note] = await store.notesForBook(5);
  assert.deepEqual(marksOf([note!], title.words), { whole: false, words: [false, false, true] });
});

test("how deep a section stands does not depend on the levels a book skips", () => {
  assert.deepEqual(depthsOf([1, 1, 5, 5, 2, 3, 1].map((level) => ({ level }))), [0, 0, 1, 1, 1, 2, 0]);
});

test("books saved without the places of their footnotes are found, others are not", async () => {
  const store = await freshStore(), footnote = { label: "1", lang: "ar", text: "شرح", word: 0 };
  const { word: _, ...old } = footnote;
  await store.saveBook(book(5, { ...amal, footnotes: [old as typeof footnote] }));
  await store.saveBook(book(6, { ...amal, footnotes: [footnote] })); await store.saveBook(book(7, amal));
  assert.deepEqual(await store.withoutPlaces(), [5]);
});

test("all notes on a text stand together, whichever book they were written in", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal, unit("p:5:a", "نص آخر")));
  await store.saveBook(book(11, ummat));
  const x = await store.start(5, "X"), y = await store.start(11, "Y");
  const add = (notebook: string, target: string, body: string, place = { from: null, to: null, quote: "" } as Pick<Note, "from" | "to" | "quote">) => store.addNote({ notebooks: [notebook], target, ...place, heading: "as noted", body });
  await add(x, "t:1", "one", at(5, 5)); await add(x, "p:5:a", "two"); await add(x, "s:5:one", "on a title"); await add(x, "t:1", "three");
  const four = await add(y, "t:1", "four"), gone = await add(y, "t:77", "in no book here");
  assert.deepEqual((await store.notedTexts()).map((t) => [t.target, t.books.map((x) => [x.bookId, x.notes]), t.name]), [["t:77", [[11, 1]], "Text"], ["t:1", [[11, 1], [5, 2]], "Saying"], ["s:5:one", [[5, 1]], "Title"], ["p:5:a", [[5, 1]], "Saying"]]);
  assert.equal((await store.notedTexts())[0]!.text, "as noted", "a note is never left out because its book is not here");
  assert.equal(await store.textOf("t:77"), null);
  await store.setDeleted(gone, true);
  assert.equal((await store.notedTexts()).length, 3);
  assert.deepEqual((await store.notesOn("t:1")).map((n) => n.body), ["one", "three", "four"]);
  assert.deepEqual((await store.textOf("t:1"))!.words, wordsOf(amal), "as the book prints it that has most of the notes");
  await store.db.exec("DELETE FROM texts"); await store.indexOld();
  assert.equal((await store.notedTexts())[0]!.text, wordsOf(amal).join(" "));
  await store.setDeleted(four, true);
  assert.deepEqual((await store.notedTexts()).find((t) => t.target === "t:1")!.books.map((x) => x.bookId), [5]);
});

test("what a text is: a verse, a hadith, both, or a saying", () => {
  const made = (own: string, quiet = "", more: object = {}) => { const u = { ...unit("t:1", ...(quiet ? [quiet, own] : [own])), ...more }; if (quiet) u.lines[0]!.quiet = true; const kinds = kindsOf(u); return [textName(u, kinds), ...kinds]; };
  assert.deepEqual(made("وَيَوْمَ يَعَضُّ", "قال تعالى:", { verse: { surah: 25, ayahFrom: 27, ayahTo: 29 } }), ["Al-Furqan 27–29", "quran"]);
  assert.deepEqual(made("قُلْ إِن كُنتُمْ", "قَالَ تَعَالَى:"), ["Verse", "quran"]);
  assert.deepEqual(made("﴿لِلَّذِينَ اَحْسَنُوا الْحُسْنَى وَزِيَادَةٌ﴾"), ["Verse", "quran"]);
  assert.deepEqual(made("الرَّجُلُ عَلَى دِينِ خَلِيلِهِ", "قال ﷺ:"), ["Hadith", "hadith"]);
  assert.deepEqual(made("قال النبي صلى الله عليه وسلم: يَقُولُ اللهُ تَبَارَكَ وَتَعَالَى ثُمَّ تَلَا ﴿وَزِيَادَةٌ﴾ [يونس: 26]"), ["Hadith with a verse", "hadith", "quran"]);
  assert.deepEqual(made("حَدِّثُوا النَّاسَ بِمَا يَعْرِفُونَ أَنْ يُكَذَّبَ اللهُ وَرَسُولُهُ", "عن عَلِيٍّ رضي الله عنه قَالَ:"), ["Saying", "saying"]);
  assert.deepEqual(made("ایک بات", "", { lang: "ur" }), ["Text", "saying"]);
});

test("when a note was taken", () => {
  const now = new Date(2026, 11, 28, 9).getTime(), on = (y: number, m: number, d: number) => when(new Date(y, m - 1, d, 23).getTime(), now);
  assert.deepEqual([on(2026, 12, 28), on(2026, 12, 27), on(2026, 12, 12), on(2025, 5, 3)], ["Today", "Yesterday", "12 December", "May 2025"]);
  assert.equal(stamp(new Date(2026, 11, 28, 23, 48).getTime(), "en-US").replace(/\s/g, " "), "Monday, 28 December 2026, 11:48 PM");
  assert.deepEqual([under(["Ustadh Bilal"]), under(["On my own"]), under(["A", "B"]), under(["A", "B", "C"]), under(["A", "On my own"])], ["Under Ustadh Bilal", "On my own", "Under A and B", "Under A and 2 others", "Under A, and on my own"]);
});

test("a phone that had books before the notes were listed by text gets them listed", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  await store.addNote({ notebooks: [await store.start(5, "X")], target: "t:1", from: null, to: null, quote: "", heading: "h", body: "kept" });
  await store.db.exec(UNSAID + "DROP TABLE review_log; DROP TABLE reviews; CREATE TABLE reviews (target TEXT PRIMARY KEY, known_at INTEGER NOT NULL) WITHOUT ROWID; DROP TABLE answers; DROP TABLE links; DROP TABLE met; DROP TABLE parts; ALTER TABLE book_texts DROP COLUMN part; DROP TABLE texts; CREATE TABLE passages (book_id INTEGER); DROP INDEX notes_also; ALTER TABLE notes DROP COLUMN also; PRAGMA user_version = 3");
  await migrate(store.db); await store.indexOld();
  assert.deepEqual((await store.notedTexts()).map((t) => [t.name, t.text, t.books[0]!.notes]), [["Saying", wordsOf(amal).join(" "), 1]]);
  assert.equal((await store.notedTexts("ملة")).length, 1);
});

test("studying stops at every place with notes, in the order of the book, a text that stands twice once", () => {
  const note = (target: string): Note => ({ id: target, notebooks: ["x"], bookId: 5, target, from: null, to: null, quote: "", heading: "", body: "", createdAt: 1, teachers: ["X"], said: null, place: null });
  const made = book(5, amal, unit("p:5:a", "نص"), unit("t:2", "نص"), amal);
  const on = byTarget([note("t:2"), note("t:1"), note("s:5:one"), note("t:99")]), rows = shownRows(made, new Set(on.keys()));
  assert.deepEqual(stopsOf(rows, on, 5).map((i) => rows[i]!.key), ["s:5:one", "s:5:one/0", "s:5:one/2"]);
  assert.deepEqual(stopsOf(rows, new Map(), 5), []);
});

test("removing a book takes its notes and teachers with it, and nothing of any other book", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal, unit("t:2", "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ")));
  await store.saveBook(book(6, ummat));
  const five = await store.start(5, "Ustadh Bilal"), six = await store.start(6, "Ustadh Bilal");
  const write = (notebook: string, target: string, body: string) => store.addNote({ notebooks: [notebook], target, from: null, to: null, quote: "", heading: "h", body });
  await write(five, "t:1", "mine"); await write(five, "t:2", "only here"); await write(six, "t:1", "in the other book");
  await store.link();
  await store.remember("last", { bookId: 5, far: 0.5 }); await store.remember("place:5", "x"); await store.remember("place:55", "y");
  await store.removeBook(5);
  assert.deepEqual((await store.shelf()).map((b) => [b.id, b.notes, b.teachers]), [[6, 1, ["Ustadh Bilal"]]]);
  assert.equal(await store.book(5), null);
  assert.deepEqual(await store.missing(), [], "it is not fetched again by itself");
  assert.deepEqual([(await store.resume())!.book.id, await store.recall("place:5"), await store.recall("place:55")], [6, null, "y"]);
  assert.deepEqual((await store.notedTexts()).map((t) => [t.target, t.books.map((b) => b.note)]), [["t:1", ["in the other book"]]]);
  assert.equal((await store.db.get<{ n: number }>("SELECT (SELECT count(*) FROM texts WHERE book_id = 5) + (SELECT count(*) FROM book_texts WHERE book_id = 5) + (SELECT count(*) FROM met WHERE key = 't:2') AS n"))!.n, 0);
  const left = await store.db.all<{ body: string; dirty: number }>("SELECT body, dirty FROM notes WHERE book_id = 5");
  assert.deepEqual(left.map((n) => [n.body, n.dirty]), [["", 1], ["", 1]], "a mark of each goes to the server");

  // taken from the library again it is a new book
  await store.saveBook(book(5, amal));
  assert.deepEqual([await store.teachers(5), (await store.notesIn(5)).length], [[], 0]);
  const again = await store.start(5, "Ustadh Bilal");
  assert.notEqual(again, five);
});

test("a note that another phone wrote in a removed book brings its teacher back", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  const five = await store.start(5, "Ustadh Bilal");
  await store.removeBook(5);
  assert.equal(await store.bringBack(), false, "nothing to bring back");
  await store.db.run(`INSERT INTO notes (id, notebook_id, book_id, target, quote, heading, body, search, created_at, updated_at, dirty) VALUES ('far', ?, 5, 't:1', '', '', 'new', 'new', 1, 1, 0)`, five);
  assert.equal(await store.bringBack(), true);
  assert.deepEqual([await store.missing(), (await store.notesIn(5)).map((n) => n.teachers)], [[5], [["Ustadh Bilal"]]]);
});

test("a note says where it was taken, and is a reference everywhere else", async () => {
  const store = await freshStore(), two = book(5, amal);
  two.sections.push({ key: "s:5:two", level: 1, title: { ur: null, ar: "الباب الثاني", roman: null }, page: 2, units: [amal, unit("p:5:b", "نص")], lostPages: [] });
  await store.saveBook(two); await store.saveBook(book(11, ummat));
  const x = await store.start(5, "X"), y = await store.start(11, "Y"), add = (notebook: string, target: string, body: string, section?: string) => store.addNote({ notebooks: [notebook], target, from: null, to: null, quote: "", heading: "h", body, ...(section !== undefined && { section }) });
  await add(x, "t:1", "in the second", "s:5:two"); await add(x, "t:1", "from before"); await add(y, "t:1", "another book", "s:11:one"); await add(x, "s:5:two", "title");
  const notes = new Map((await store.notesForBook(5)).map((n) => [n.body, n]));
  assert.deepEqual(notes.get("in the second")!.place, { key: "s:5:two", title: "الباب الثاني", lang: "ar", sure: true });
  assert.deepEqual(notes.get("from before")!.place, { key: "s:5:one", title: "باب", lang: "ur", sure: false }, "the first place its text stands at");
  assert.equal(notes.get("title")!.place!.title, "الباب الثاني");
  const away = (section: string) => [...notes.values()].filter((n) => isReference(n, 5, section)).map((n) => n.body);
  assert.deepEqual(away("s:5:one"), ["in the second", "another book"]);
  assert.deepEqual(away("s:5:two"), ["another book"], "where a note was taken is not guessed");
  const rows = shownRows(two, new Set()), stops = (...bodies: string[]) => stopsOf(rows, byTarget(bodies.map((b) => notes.get(b)!)), 5).map((i) => rows[i]!.key);
  assert.deepEqual([stops("in the second"), stops("from before"), stops("another book")], [["s:5:two/0"], ["s:5:one/0"], ["s:5:one/0"]], "studied where it was taken");
  assert.deepEqual(byPlace([notes.get("in the second")!, notes.get("another book")!, notes.get("title")!]).map((g) => g.map((n) => n.body)), [["title", "in the second"], ["another book"]]);
  assert.equal(originOf({ target: "here", origin: "there" }), "there");
});

test("bookmarks stand in the order of the book, once each, and go with it", async () => {
  const store = await freshStore();
  await store.saveBook(book(5, amal));
  const mark = (row: string, page: number) => ({ row, section: "s:5:one", target: "t:1", page, heading: "باب", headingLang: "ur", text: "نص", lang: "ar" });
  await store.bookmark(5, mark("s:5:one/3", 9)); await store.bookmark(5, mark("s:5:one/0", 2)); await store.bookmark(5, mark("s:5:one/0", 2)); await store.bookmark(6, mark("s:6:one/0", 1));
  assert.deepEqual((await store.bookmarks(5)).map((b) => b.row), ["s:5:one/0", "s:5:one/3"]);
  assert.deepEqual({ ...(await store.bookmarks(5))[1] }, mark("s:5:one/3", 9));
  await store.removeBookmark(5, "s:5:one/3");
  assert.equal((await store.bookmarks(5)).length, 1);
  await store.removeBook(5);
  assert.deepEqual([(await store.bookmarks(5)).length, (await store.bookmarks(6)).length], [0, 1]);
});
