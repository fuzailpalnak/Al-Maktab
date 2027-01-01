import assert from "node:assert/strict";
import { test } from "node:test";
import { allVerses } from "../src/study/quran.ts";
import { coreOf, findVerses, fits, FITS, isEnough, litIn, passagesFor, verseChoice, verseOfKey, verseWithin } from "../src/study/said.ts";
import { verseTexts } from "../src/study/quran.ts";
import { readPassages } from "../src/study/shamela.ts";
import { book, freshStore, unit } from "./helpers.ts";

const keys = (typed: string) => findVerses(typed).verses.map((v) => v.key);

test("a verse by its surah and number, however that is written", () => {
  for (const typed of ["64:16", "64 16", "taghabun 16", "At-Taghabun 16", "surah taghabun 16", "at taghabun: 16", "التغابن 16", "سورة التغابن ١٦", "Tagabun 16"]) assert.ok(keys(typed).includes("q:64:16"), `${typed}: ${keys(typed)}`);
  assert.deepEqual(keys("baqara 255"), ["q:2:255"]);
  assert.deepEqual(keys("bakarah 285-286"), ["q:2:285-286"]);
  assert.deepEqual(keys("2:285-286"), ["q:2:285-286"]);
  assert.deepEqual(keys("taghabun 99"), [], "there is no such verse");
  assert.deepEqual([findVerses("baqarah").number, findVerses("البقرة").number, findVerses("2").number, findVerses("hello there").number], [true, true, true, false]);
  assert.deepEqual([verseOfKey("q:2:285-286"), verseOfKey("q:64:16"), verseOfKey("t:1")], [{ surah: 2, from: 285, to: 286 }, { surah: 64, from: 16, to: 16 }, null]);
});

test("a verse by a few words: also unfinished, without the letter before it, or as it was heard", () => {
  assert.deepEqual(keys("ما استطعتم"), ["q:8:60", "q:64:16"]);
  assert.ok(keys("اتقوا الله ما استط").includes("q:64:16"), "فاتقوا is found by اتقوا");
  assert.deepEqual(keys("فاتقوا الله ما استتعتم"), ["q:64:16"], "ت for ط");
  assert.deepEqual(keys("فَاتَّقُوا اللَّهَ مَا اسْتَطَعْتُمْ"), ["q:64:16"]);
  assert.deepEqual(keys("إن مع العسر يسرا"), ["q:94:5", "q:94:6"]);
  const common = findVerses("الله");
  assert.ok(common.verses.length === 12 && common.many > 1000, "a common word says how many there are");
  assert.deepEqual(keys("هذا كلام ليس في القرآن أبدا"), []);
});

test("four words in a row, from anywhere, find nearly every verse", () => {
  let n = 0, there = 0, few = 0;
  verseTexts().forEach(({ verse, text }, i) => {
    const words = text.split(" ");
    if (i % 9 || words.length < 5) return;
    const at = i % (words.length - 3), { verses, many } = findVerses(words.slice(at, at + 4).join(" "));
    n++;
    if (verses.some((v) => v.key === `q:${verse.surah}:${verse.ayah}`)) there++;
    if (many <= 5) few++;
  });
  assert.equal(allVerses().length, verseTexts().length);
  assert.ok(there / n > 0.97 && few / n > 0.94, `${there} and ${few} of ${n}`);
});

test("a verse written in a note is recognised, but not one the note is on already, nor a few common words", () => {
  const hadith = unit("t:9", "ما نهيتكم عنه فاجتنبوه وما أمرتكم به فأتوا منه ما استطعتم");
  assert.equal(verseWithin("Same as فاتقوا الله ما استطعتم, as far as you are able", hadith)?.key, "q:64:16");
  assert.equal(verseWithin("Same as فاتقوا الله ما استطعتم", unit("t:1", "﴿فاتقوا الله ما استطعتم واسمعوا﴾")), null);
  assert.equal(verseWithin("the words قال رسول الله are in every chain", hadith), null);
  assert.equal(verseWithin("only English", hadith), null);
});

const result = (book: string, title: string, author: string, ref: string, text: string) => `<article class="srch-result"><div class="srch-result-title"><a target="_blank" href="https://shamela.ws/book/${book}"><b><span class="text-primaryy">${title}</span></b> <span class="text-gray">[${author}]</span></a> <span class="text-gray srch-page-ref">${ref}</span></div><p class="srch-snippet"> <span class="srch-snippet-text">${text}</span> <button data-cid="x">عرض المزيد</button></p></article>`;
const ANSWER = [
  result("10757/580", "صحيح الجامع الصغير وزيادته", "ناصر الدين الألباني", "(ج 1، ص 642)", "٣٤٢٠ - «<em>الدين</em> <em>يسر</em> ولن يغالب الدين أحد إلا غلبه» .(صحيح) ٣٤٢١ - «الدينار بالدينار والدرهم بالدرهم»"),
  result("735/81", "صحيح البخاري - ت البغا", "البخاري", "(ج 1، ص 23)", "عَنِ النَّبِيِّ ﷺ قَالَ:(إِنَّ <em>الدِّينَ</em> <em>يُسْرٌ</em> (٢)، وَلَنْ يُشَادَّ الدِّينَ أَحَدٌ إِلَّا غَلَبَهُ"),
  result("735/3821", "صحيح البخاري - ت البغا", "البخاري", "(ج 2، ص 841)", "(أدى الله عنه) يسر له ما يؤدي منه من فضله"),
  result("99/5", "كتاب", "فلان &amp; فلان", "(ص 46)", "قال: «الدين يسر ولن يغالب الدين أحد إلا غلبه»"),
].join("");

test("Shamela's answer: only what has the words, the great collections first, no wording twice", () => {
  const found = readPassages(ANSWER);
  assert.deepEqual([found.length, found[3]!.author, found[3]!.ref, found[1]!.text.includes("(٢)")], [4, "فلان & فلان", "p. 46", false]);
  const choices = passagesFor("الدين يسر", found);
  assert.deepEqual(choices.map((c) => [c.key, c.ref]), [["w:735:81", "vol. 1, p. 23"], ["w:10757:580", "vol. 1, p. 642"]]);
  assert.equal(choices[1]!.text, "الدين يسر ولن يغالب الدين أحد إلا غلبه", "not the hadith after it");
  assert.ok(choices[1]!.around.includes("الدينار"));
  assert.ok(choices[0]!.text.startsWith("إِنَّ الدِّينَ") && choices[0]!.text.endsWith("…"), "without the chain, and said to be cut off");
  const more = readPassages(result("8/1", "سنن النسائي", "النسائي", "(ج 8، ص 205)", "٢٨ - باب الدِّين يُسْر") + ANSWER + result("736/9", "صحيح البخاري - ط أخرى", "البخاري", "(ص 9)", "، الدين يسر فسددوا"));
  assert.deepEqual(passagesFor("الدين يسر", more).map((c) => c.key), ["w:735:81", "w:10757:580", "w:8:1"], "the title of a chapter last, and one edition of a book");
  assert.deepEqual(passagesFor("من أكل الموز في الصباح دخل السوق", found), []);
  assert.deepEqual(passagesFor("actions are by intentions", found), []);
  assert.deepEqual(readPassages("<div>لا نتائج</div>"), []);
});

test("what was typed counts by its own words, and is shown in the text", () => {
  assert.ok(fits("الدين يسر", "إِنَّ الدِّينَ يُسْرٌ، وَلَنْ يُشَادَّ") >= FITS);
  assert.ok(fits("قال رسول الله الدين يسر", "قال رسول الله من صام رمضان") < FITS, "a chain is not a hadith");
  assert.deepEqual([isEnough("الدين"), isEnough("الدين يسر"), isEnough("religion is ease"), isEnough("")], [false, true, false, false]);
  assert.deepEqual(litIn("إِنَّ الدِّينَ يُسْرٌ، وَلَنْ", "الدين يسر").map((w) => w.lit), [false, true, true, false]);
  assert.equal(coreOf("بلا علامات الدين يسر", "الدين يسر"), "بلا علامات الدين يسر");
  assert.equal(verseChoice({ surah: 115, from: 1, to: 1 }), null);
});

/** A book with hadith 9, and another that prints the verse the teacher mentions. */
async function lesson() {
  const store = await freshStore(), nine = unit("t:9", "قال رسول الله ﷺ ما نهيتكم عنه فاجتنبوه وما أمرتكم به فأتوا منه ما استطعتم"), verse = { ...unit("t:64", "﴿فاتقوا الله ما استطعتم واسمعوا وأطيعوا﴾"), verse: { surah: 64, ayahFrom: 16, ayahTo: 16 } };
  await store.saveBook(book(5, nine, unit("t:1", "إنما الأعمال بالنيات وإنما لكل امرئ ما نوى"))); await store.saveBook(book(6, verse));
  const nb = await store.start(5, "Ustadha Maryam"), [choice] = findVerses("64:16").verses;
  const place = { notebooks: [nb], target: "t:9", from: 14, to: 15, quote: "ما استطعتم", heading: "قال رسول الله" };
  const id = await store.addNote({ ...place, body: "As far as you are able", said: { kind: "quran", key: choice!.key, words: "64:16" }, choice: choice! });
  await store.link();
  return { store, nb, id, place };
}

test("a note on a mentioned verse stands on the hadith, on the verse, and in the book that prints it", async () => {
  const { store, id } = await lesson(), [own] = await store.notesIn(5);
  assert.deepEqual([own!.target, own!.said!.key, own!.said!.text!.name], ["t:9", "q:64:16", "At-Taghabun 16"]);
  const rows = await store.notedTexts();
  assert.deepEqual(rows.map((r) => [r.target, r.name, r.books.map((b) => [b.bookId, b.said])]).sort(), [["q:64:16", "At-Taghabun 16", [[5, true]]], ["t:9", "Hadith", [[5, false]]]]);
  assert.deepEqual((await store.notesMentioning("q:64:16")).map((n) => n.id), [id]);
  assert.deepEqual([...await store.mentionedIn(6)].map(([t, n]) => [t, n.map((x) => x.id)]), [["t:64", [id]]], "under the verse as the other book prints it");
  assert.deepEqual([...await store.mentionedIn(5)], [], "not once more on its own hadith");
  assert.equal((await store.textOf("q:64:16"))!.unit!.verse!.surah, 64);
  assert.ok((await store.linkedNotes("q:64:16")).length === 0 && (await store.linksOf("q:64:16")).some((l) => l.key === "t:64" && l.verdict === "same"));
  await store.addNote({ notebooks: [await store.start(6, "Bilal")], target: "t:64", from: null, to: null, quote: "", heading: "v", body: "Taqwa" });
  await store.link();
  const together = (await store.notedTexts()).find((r) => r.target === "t:64")!;
  assert.deepEqual(together.books.map((b) => [b.bookId, b.said]), [[6, false], [5, true]], "one row for the verse, with both books");
  assert.deepEqual((await store.notedTexts("able")).map((r) => r.target).sort(), ["t:64", "t:9"]);
});

test("only words for now, chosen later, or never", async () => {
  const { store, place } = await lesson();
  const id = await store.addNote({ ...place, body: "Ease", said: { kind: "hadith", key: null, words: "الدين يسر" } });
  assert.deepEqual((await store.toChoose()).map((n) => [n.id, n.said!.words, n.said!.text]), [[id, "الدين يسر", null]]);
  assert.equal((await store.notedTexts()).length, 2, "what is not chosen is no text yet");
  assert.deepEqual((await store.notedTexts("يسر")).map((r) => r.target), ["t:9"], "but its words are found");
  const [bukhari] = passagesFor("الدين يسر", readPassages(ANSWER));
  await store.editNote(id, "Ease", { kind: "hadith", key: bukhari!.key, words: "الدين يسر" }, bukhari!);
  assert.deepEqual([(await store.toChoose()).length, (await store.note(id))!.said!.text!.ref, (await store.notedTexts()).some((t) => t.target === "w:735:81")], [0, "vol. 1, p. 23", true]);
  await store.editNote(id, "Ease, and steadiness");
  assert.equal((await store.note(id))!.said!.key, "w:735:81", "changing the note leaves its text");
  await store.editNote(id, "Ease", { kind: "hadith", key: "own", words: "الدين يسر" });
  assert.deepEqual([(await store.toChoose()).length, (await store.notedTexts()).length], [0, 2]);
});

test("the books here are searched for hadith and sayings, not for verses nor the text in hand", async () => {
  const { store } = await lesson();
  assert.deepEqual((await store.textsWith("الأعمال بالنيات", "t:9")).map((c) => [c.key, c.name]), [["t:1", "Book 5"]]);
  assert.deepEqual(await store.textsWith("نهيتكم عنه فاجتنبوه", "t:9"), []);
  assert.deepEqual(await store.textsWith("فاتقوا الله ما استطعتم", "t:9"), []);
  assert.deepEqual(await store.textsWith("", "t:9"), []);
});

test("deleting the notes of a book leaves nothing of what was mentioned, and a new phone knows a verse again", async () => {
  const { store } = await lesson();
  await store.db.exec("DELETE FROM mentioned; DELETE FROM texts WHERE book_id = 0");
  assert.equal((await store.notesIn(5))[0]!.said!.text, null);
  await store.link();
  assert.deepEqual([(await store.notesIn(5))[0]!.said!.text!.name, (await store.notedTexts())[0]!.name], ["At-Taghabun 16", "At-Taghabun 16"]);
  await store.deleteNotesIn(5);
  assert.deepEqual([(await store.db.get("SELECT 1 FROM notes WHERE said_words IS NOT NULL")), await store.notedTexts(), (await store.mentionedIn(6)).size], [null, [], 0]);
});
