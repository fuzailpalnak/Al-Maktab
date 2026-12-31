import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fold } from "@almaktab/reading";
import { createHash } from "node:crypto";
import { beside, compare, Finder, ready, versesIn, wordings, type Ready, type Verdict } from "../src/study/links.ts";
import { QURAN } from "../src/study/quran-text.ts";
import { allVerses, bones, versesOf } from "../src/study/quran.ts";
import { locate, quoteOf, wordsOf } from "../src/study/model.ts";
import { keepLinking } from "../src/data/linking.ts";
import { book, freshStore, unit } from "./helpers.ts";

const of = (text: string) => wordings({ lang: "ar", lines: [{ text, quiet: false }] }).map(ready);
const verdict = (a: string, b: string) => compare(of(a), of(b))?.verdict ?? null;
const real = JSON.parse(readFileSync(new URL("./fixtures/bukhari.json", import.meta.url), "utf8")) as { again: [number, number][]; ours: [number, string][]; bukhari: Record<string, string> };

test("300 real hadith: most are found in al-Bukhari by themselves, and none is linked to another one", () => {
  const theirs = new Map(Object.entries(real.bukhari).map(([n, t]) => [Number(n), of(t)])), again = new Set(real.again.map(String));
  const groups = new Map([...theirs].map(([n, t]) => [n, new Set(t.flatMap((x) => x.groups))])), wrong: string[] = [], count: Record<Verdict | "none", number> = { same: 0, ask: 0, none: 0 };
  let near = 0, asked = 0;
  const common = (a: Ready[], n: number) => a.some((x) => x.groups.some((g) => groups.get(n)!.has(g)));
  for (const [number, text] of real.ours) {
    const own = of(text);
    count[compare(own, theirs.get(number)!)?.verdict ?? "none"]++;
    for (const [n, t] of theirs) {
      if (n === number || !common(own, n)) continue;
      near++;
      const found = compare(own, t)?.verdict;
      if (found === "ask") asked++;
      if (found === "same" && !again.has(String([number, n]))) wrong.push(`${number} -> ${n}: ${text.slice(0, 80)}`);
    }
  }
  assert.deepEqual(wrong, [], "a wrong link is worse than a missed one");
  assert.ok(near > 1000, "the others do have words in common");
  assert.ok(count.same >= 220 && count.same + count.ask >= 255, JSON.stringify(count));
  assert.ok(asked <= 10, `${asked} needless questions`);
});

test("one word can make another hadith: that is asked, never linked", () => {
  assert.equal(verdict("من صام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه", "عن أبي هريرة قال قال رسول الله ﷺ من قام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه"), "ask");
  assert.equal(verdict("من يصوم يوما في سبيل الله باعده الله عن النار", "من يقوم يوما في سبيل الله باعده الله عن النار"), "ask");
});

test("harakat, spelling, the chain before and the text after do not matter; what every chain says links nothing", () => {
  assert.equal(verdict("اِنَّمَا الاَعْمَالُ بِالنِّيَّاتِ، وَاِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى.", "حدثنا الحميدي عن عمر رضي الله عنه قال سمعت رسول الله ﷺ يقول: «إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى، فمن كانت هجرته إلى دنيا يصيبها»"), "same");
  assert.equal(verdict("لا تحقرن من المعروف شيئا ولو أن تلقى أخاك بوجه طلق", "لا تحقرن من المعروف شيئا ولو أن تلقى أخاك بوجه طليق رواه مسلم"), "same");
  assert.equal(verdict("عن أبي هريرة رضي الله عنه قال قال رسول الله ﷺ", "عن أبي هريرة رضي الله عنه قال قال رسول الله ﷺ من حسن إسلام المرء تركه ما لا يعنيه"), null);
});

test("what is said everywhere links nothing, nor does the name of a book", () => {
  assert.equal(verdict("من شهد أن لا إله إلا الله وأن محمدا رسول الله حرم الله عليه النار", "بني الإسلام على خمس شهادة أن لا إله إلا الله وأن محمدا رسول الله وإقام الصلاة"), null);
  assert.equal(verdict("إن الذين آمنوا وعملوا الصالحات لهم جنات النعيم", "إلا الذين آمنوا وعملوا الصالحات وتواصوا بالحق"), null);
  assert.equal(verdict("(الخصائص الكبرى للسيوطي ج١ ص٨٢)", "ولم أورد أشد نكارة منها (الخصائص الكبرى للسيوطي ج١ ص٨٢)"), null);
});

test("a verse is no question: not beside another verse, nor beside a hadith that shares a phrase with it", () => {
  const text = (key: string, words: string) => ({ key, versions: wordings(unit(key, words)), verses: versesIn(unit(key, words)) });
  const a = text("a", "﴿لا يكلف الله نفسا إلا وسعها﴾"), b = text("b", "﴿والذين آمنوا وعملوا الصالحات لا نكلف نفسا إلا وسعها أولئك أصحاب الجنة هم فيها خالدون﴾");
  assert.deepEqual(new Finder([a]).find(b), []);
  assert.deepEqual(new Finder([text("d", "﴿فاعلم أنه لا إله إلا الله واستغفر لذنبك﴾")]).find(text("e", "من مات وهو يعلم أنه لا إله إلا الله دخل الجنة واستغفر لذنبه")), []);
  assert.deepEqual(new Finder([a]).find(text("c", "﴿لا يكلف الله نفسا إلا وسعها لها ما كسبت وعليها ما اكتسبت﴾")).map((l) => l.verdict), ["same"]);
});

test("references do not count, and each version of a text is compared for itself", () => {
  assert.equal(verdict("آيَةُ الْإِيمَانِ حُبُّ الْأَنْصَارِ وَآيَةُ النِّفَاقِ بُغْضُ الْأَنْصَارِ هذا لفظ البخاري ولمسلم: آيَةُ الْمُنَافِقِ بُغْضُ الْأَنْصَارِ [خ: الإيمان 17]", "عن النبي ﷺ قال آية الإيمان حب الأنصار وآية النفاق بغض الأنصار"), "same");
});

test("the Quran text is the one of the Tanzil Project, letter for letter, and whole", () => {
  assert.equal(createHash("sha256").update(QURAN).digest("hex"), "228df2a717671aeb9d2ff573002bd28d6b3f973f4bc7153554e3a81663d67610");
  const all = allVerses(), lines = QURAN.split("\n").filter((l) => /^\d/.test(l));
  assert.equal(all.length, 6236);
  for (const [i, line] of lines.entries()) {
    const [surah, ayah, words] = line.split("|") as [string, string, string], own = ayah === "1" && surah !== "1" && surah !== "9" ? words.replace("بسم الله الرحمن الرحيم ", "") : words;
    assert.equal(all[i]!.letters, bones(fold(own)), `${surah}:${ayah}`);
  }
});

test("a verse is known by its words, in part, in other spellings, and against a misprinted number", () => {
  const found = (text: string) => versesIn(unit("p:1", text)).map((v) => `${v.surah}:${v.from}-${v.to}${v.own ? "=" : ""}`);
  assert.deepEqual(found("﴿فَاعْبُدْهُ وَاصْطَبِرْ لِعِبَادَتِهِ﴾"), ["19:65-65="]);
  assert.deepEqual(found("قَالَ تَعَالَى: وَلَا تَيْأَسُوا مِنْ رَوْحِ اللهِ إِنَّهُ لَا يَيْأَسُ مِنْ رَوْحِ اللهِ إِلَّا الْقَوْمُ الْكَافِرُونَ."), ["12:87-87="]);
  assert.deepEqual(found("﴿إِنَّ فِي خَلْقِ السَّمٰوٰتِ وَالْأَرْضِ وَاخْتِلَافِ اللَّيْلِ وَالنَّهَارِ لَآيَاتٍ لِأُولِي الْأَلْبَابِ﴾"), ["3:190-190="]);
  assert.deepEqual(found("قال تعالى: ﴿إنا أنزلناه قرآنا عربيا لعلكم تعقلون﴾ [يوسف: 4]"), ["12:2-2="]);
  assert.deepEqual(found("قال قتادة في معنى الصبر كلاما طويلا نافعا ثم تلا ﴿قد أفلح المؤمنون الذين هم في صلاتهم خاشعون﴾"), ["23:1-2"]);
  assert.deepEqual([found("﴿فاستبقوا الخيرات﴾"), found("﴿فاستبقوا الخيرات﴾ [المائدة: 48]")], [["2:148-148=", "5:48-48="], ["5:48-48="]], "the number tells which of two places");
  assert.deepEqual(versesOf("وهو على كل شيء قدير"), [], "said in many places");
  assert.deepEqual(found("قال الشافعي: كل بدعة ضلالة وكل ضلالة في النار"), []);
});

test("verses by surah and number, however the reference is written", () => {
  const verses = (text: string) => versesIn(unit("p:1", text)).map((v) => `${v.surah}:${v.from}-${v.to}`);
  assert.deepEqual(verses("{فاستبقوا الخيرات} [البقرة: ١٤٨] ثم (آل عمران: من الآية١٠٢) و[سورة الملك: 2، 3]"), ["2:148-148", "3:102-102", "67:2-3"]);
  assert.deepEqual(verses("[يا رب] ورواه [البخاري: 12] في عام [1430]"), []);
  const [link] = new Finder([{ key: "a", versions: [], verses: [{ surah: 2, from: 282, to: 283, own: true }] }]).find({ key: "b", versions: [], verses: [{ surah: 2, from: 282, to: 282, own: false }] });
  assert.deepEqual(link, { key: "a", verdict: "same", share: 1 });
  const own = (text: string) => versesIn(unit("p:1", text)).map((v) => v.own);
  assert.deepEqual([own("قال تعالى: {فاستبقوا الخيرات} [البقرة: 148]"), own("ومن الأدلة على أن الأمر يقتضي الفور ولا يجوز تأخيره قوله تعالى {فاستبقوا الخيرات} [البقرة: 148]")], [[true], [false]]);
  const cites = { versions: [], verses: [{ surah: 2, from: 282, to: 282, own: false }] };
  assert.deepEqual(new Finder([{ key: "a", ...cites }]).find({ key: "b", ...cites }), [], "two explanations that cite one verse are not one text");
});

const short = unit("t:1", "إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى"), long = unit("p:9:1:a", "عن عمر قال سمعت رسول الله ﷺ يقول: إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى، فمن كانت هجرته لدنيا يصيبها فهجرته إلى ما هاجر إليه");
const fasts = unit("p:9:2:b", "من صام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه"), stands = unit("t:2", "من قام رمضان إيمانا واحتسابا غفر له ما تقدم من ذنبه");
async function noted(target: string, bookId: number, ...books: Parameters<typeof book>[]) {
  const store = await freshStore();
  for (const b of books) await store.saveBook(book(...b));
  await store.addNote({ notebooks: [await store.start(bookId, "X")], target, from: null, to: null, quote: "", heading: "", body: "b" });
  await store.link();
  return store;
}

test("a noted text is linked with other books, seen from both sides, and its words are found there", async () => {
  const store = await noted("t:1", 5, [5, short, stands], [9, long, fasts]);
  assert.deepEqual((await store.linksOf("t:1")).map((l) => [l.key, l.verdict]), [["p:9:1:a", "same"]]);
  assert.deepEqual((await store.linksOf("p:9:1:a")).map((l) => [l.key, l.verdict]), [["t:1", "same"]]);
  assert.deepEqual(await store.linksOf("t:2"), [], "nothing is noted on it yet");
  const words = wordsOf(short), quote = quoteOf(words, { from: 1, to: 2 }), there = locate({ from: 1, to: 2, quote }, wordsOf(long))!;
  assert.equal(quoteOf(wordsOf(long), there), "الأعمال بالنيات");
});

test("a book that comes later is compared with what was noted before, also one that comes meanwhile", async () => {
  const store = await noted("t:1", 5, [5, short]);
  assert.deepEqual(await store.linksOf("t:1"), []);
  await store.saveBook(book(8, unit("p:8:1:x", "إنما الأعمال بالنيات وإنما لكل امرئ ما نوى")));
  const working = store.link();
  await store.saveBook(book(9, long));
  await working; await store.link();
  assert.deepEqual((await store.linksOf("t:1")).map((l) => l.key).sort(), ["p:8:1:x", "p:9:1:a"]);
});

test("a person's answer goes before what was found, and can be taken back", async () => {
  const store = await noted("t:2", 5, [5, stands], [9, long, fasts]), links = async (key: string) => (await store.linksOf(key)).map((l) => [l.key, l.verdict]);
  assert.deepEqual(await links("t:2"), [["p:9:2:b", "ask"]]);
  await store.answer("p:9:2:b", "t:2", false);
  assert.deepEqual([await links("t:2"), await links("p:9:2:b")], [[], []]);
  await store.answer("t:2", "p:9:2:b", true);
  assert.deepEqual([await links("t:2"), await links("p:9:2:b")], [[["p:9:2:b", "same"]], [["t:2", "same"]]]);
  await store.answer("t:2", "p:9:2:b", null);
  assert.deepEqual(await links("t:2"), [["p:9:2:b", "ask"]]);
  await store.answer("t:2", "p:9:1:a", true);
  assert.deepEqual((await links("t:2"))[0], ["p:9:1:a", "same"], "two texts that share no words, put together by hand");
});

test("another book's notes stand under the same text in this one, after an answer too, and a book that prints the text itself has them once", async () => {
  const store = await noted("t:1", 5, [5, short, stands], [9, long, fasts], [11, short, unit("p:11:1:c", "قال النبي ﷺ إنما الأعمال بالنيات وإنما لكل امرئ ما نوى فمن كانت هجرته إلى الله")]);
  const here = async (id: number) => (await store.notesForBook(id)).map((n) => [n.target, n.bookId]);
  assert.deepEqual([await here(5), await here(9), await here(11)], [[["t:1", 5]], [["p:9:1:a", 5]], [["t:1", 5]]]);
  assert.deepEqual((await store.shelf()).map((b) => [b.id, b.notes, b.linked]).sort(), [[11, 0, 1], [5, 1, 0], [9, 0, 1]].sort());
  assert.deepEqual(await store.notesElsewhere(5), [], "its own are not from elsewhere");
  await store.answer("t:1", "p:9:1:a", false);
  assert.deepEqual([await here(9), (await store.shelf()).find((b) => b.id === 9)!.linked], [[], 0]);
  await store.answer("t:1", "p:9:2:b", true);
  assert.deepEqual(await here(9), [["p:9:2:b", 5]], "put together by hand");
});

test("the list of notes has one row for a text of two books, asks only between noted texts, and a verse in two hadith does not make them one", async () => {
  const store = await noted("t:1", 5, [5, short, stands], [9, long, fasts]), y = await store.start(9, "Y");
  const note = (target: string, body: string) => store.addNote({ notebooks: [y], target, from: null, to: null, quote: "", heading: "", body });
  const list = async (typed?: string, apart?: boolean) => (await store.notedTexts(typed, apart)).map((t) => [t.target, t.asks, ...t.books.map((b) => `${b.bookId}:${b.note}:${b.notes}`)]);
  await note("p:9:1:a", "long one"); await store.link();
  assert.deepEqual(await list(), [["p:9:1:a", false, "9:long one:1", "5:b:1"]]);
  assert.deepEqual([await list("b"), await list("long one"), await list("nothing")], [[["p:9:1:a", false, "9:long one:1", "5:b:1"]], [["p:9:1:a", false, "9:long one:1", "5:b:1"]], []], "found by a note on either");
  assert.deepEqual((await list("", true)).map((t) => t[0]), ["p:9:1:a", "t:1"]);
  await note("p:9:2:b", "fasting"); await store.link();
  assert.equal((await list())[0]![1], false, "the other one has no notes: nothing to ask");
  const x = await store.start(5, "X");
  await store.addNote({ notebooks: [x], target: "t:2", from: null, to: null, quote: "", heading: "", body: "praying" }); await store.link();
  assert.deepEqual((await list()).map((t) => [t[0], t[1]]), [["t:2", true], ["p:9:2:b", true], ["p:9:1:a", false]]);
  assert.deepEqual((await store.linkedNotes("t:2")).map((l) => [l.key, l.verdict]), [["p:9:2:b", "ask"]]);
  const before = await store.answer("t:2", "p:9:2:b", false);
  assert.deepEqual([before, (await list()).some((t) => t[1])], [null, false]);
  assert.equal(await store.answer("p:9:2:b", "t:2", before), false, "it says what was there, to take it back");
  assert.equal((await list())[0]![1], true);
  // t:2 with both others, which have nothing to do with each other
  await store.answer("t:2", "p:9:2:b", true); await store.answer("t:2", "t:1", true);
  assert.deepEqual(await list(), [["t:2", false, "5:praying:2", "9:fasting:1"], ["p:9:1:a", false, "9:long one:1", "5:b:1"]]);
  assert.deepEqual((await store.linkedNotes("p:9:2:b")).map((l) => [l.key, l.own]), [["t:2", true]]);
});

test("two texts laid side by side: what differs is marked, letters and honorifics apart, and a long chain is passed over", () => {
  const other = (a: string, b: string) => { const words = a.split(" "), d = beside(words, b.split(" ")); return { red: words.filter((_, i) => !d.same[i]), shared: words.slice(d.from, d.to + 1).join(" ") }; };
  assert.deepEqual(other("مَنْ قَامَ رَمَضَانَ إِيمَانًا وَاحْتِسَابًا", "من صام رمضان إيمانا واحتسابا").red, ["قَامَ"]);
  assert.deepEqual(other("إن أحب الأعمال إلى الله ما دووم عليه وإن قل", "أحب الأعمال إلى الله تعالى أدومها، وإن قل").red, ["دووم", "عليه"]);
  assert.deepEqual(other("من قام رمضان [خ: الإيمان 38 - م: صلاة المسافرين 175 - (760)] عن أبي هريرة", "من صام رمضان").red, ["قام"]);
  assert.deepEqual(other("قال رسول الله ﷺ إنما الأعمال بالنيات", "قال رسول الله إنما الأعمال بالنيات").red, []);
  assert.deepEqual(other("حدثنا عبد الله عن سفيان عن يحيى قال رسول الله ﷺ إنما الأعمال بالنيات وإنما لكل امرئ ما نوى", "إنما الأعمال بالنيات").shared, "إنما الأعمال بالنيات");
});

test("links are looked for by themselves, a moment after a note, and again when something came meanwhile", async () => {
  const store = await freshStore(), stop = keepLinking(store, 1), quiet = () => new Promise((r) => setTimeout(r, 60));
  await store.saveBook(book(5, short, stands)); await quiet();
  await store.addNote({ notebooks: [await store.start(5, "X")], target: "t:1", from: null, to: null, quote: "", heading: "", body: "b" });
  void store.link(); await store.saveBook(book(9, long, fasts)); await quiet();
  assert.deepEqual((await store.notesForBook(9)).map((n) => n.target), ["p:9:1:a"]);
  let told = 0; store.subscribe(() => { told++; }); store.changed(); await quiet(); stop();
  assert.equal(told, 1, "with nothing new it stays still");
});
