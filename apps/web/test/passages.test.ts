import assert from "node:assert/strict";
import { test } from "node:test";
import type { Block, Footnote } from "@almaktab/contracts";
import { introduces, isVerse, layers, layOut, paragraphs, partOf, partOfPage, passages, referencesFrom, searchable, withReferences } from "../src/lib/passages.ts";

let id = 0;
const block = (lang: string, text = lang, more: Partial<Block> = {}) =>
  ({ id: ++id, lang, dir: "rtl", text, kind: "paragraph", level: null, page: 1, pageEnd: 1, sectionId: 1, footnoteRefs: [], quranSpans: [], quranRefs: [], ...more }) as Block;
const langs = (bs: Block[]) => bs.map((b) => b.lang).join(" ");
const none = { ur: false, en: false };

test("a passage is the Arabic with its translations; the next Arabic begins another", () => {
  const got = passages(["ar", "ar", "ur", "en", "ar", "ur", "en", "en"].map((l) => block(l)));
  assert.deepEqual(got.map((u) => langs(u.blocks)), ["ar ar ur en", "ar ur en en"]);
});

test("a run in one language is cut into paragraphs, each with its introduction", () => {
  const got = passages([block("ar", "قال تعالى:"), block("ar", "نص."), block("ar", "[الملك 2]"), block("ar", "وقال أيضا.")]);
  assert.deepEqual(got.map((u) => u.blocks.length), [3, 1]);
});

test("only the Arabic shows, until a translation is chosen", () => {
  const unit = { blocks: ["ar", "ur", "en"].map((l) => block(l)) };
  const show = (u: typeof unit, chosen: typeof none) => layers(u, chosen).map((l) => l.lang + (l.translation ? "*" : "")).join(" ");
  assert.equal(show(unit, none), "ar");
  assert.equal(show(unit, { ur: true, en: false }), "ar ur*");
  assert.equal(show(unit, { ur: true, en: true }), "ar ur* en*");
  const urdu = { blocks: [block("ar"), block("ur")] };
  assert.equal(show(urdu, none), "ar");
  assert.equal(show(urdu, { ur: false, en: true }), "ar ur*", "the other translation stands in for a missing one");
  const own = { blocks: [block("und"), block("ur"), block("en")] };
  assert.equal(show(own, none), "ar ur", "without Arabic, the book's own words show");
  assert.equal(show({ blocks: own.blocks.slice(1) }, { ur: false, en: true }), "en");
});

test("a topic opens with its title; sections that are only a title lead into it", () => {
  const laid = layOut({
    id: 5, footnotes: [], lostPages: [], blocks: [
      block("ur", "باب", { kind: "heading", sectionId: 4 }),
      block("ur", "وقت", { kind: "heading", sectionId: 5 }), block("en", "Waqt", { sectionId: 5 }), block("ar", "نص", { sectionId: 5 }),
    ],
  });
  assert.deepEqual([laid.title?.text, laid.roman?.text, laid.leading, laid.parts.length], ["وقت", "Waqt", [4], 1]);
  assert.equal(laid.parts[0]!.length, 1);
});

test("a long topic is divided between passages, evenly, with its unreadable pages in place", () => {
  const long = "ا".repeat(500);
  const blocks = Array.from({ length: 5 }, (_, i) => [block("ar", long, { page: i + 1, pageEnd: i + 1 }), block("ur", long, { page: i + 1, pageEnd: i + 1 })]).flat();
  const laid = layOut({ id: 1, blocks, footnotes: [], lostPages: [] });
  assert.equal(laid.parts.length, 3);
  assert.equal(laid.parts.flat().length, 5);
  assert.equal(partOf(laid, blocks[0]!.id), 0);
  assert.equal(partOf(laid, blocks[9]!.id), 2);
  assert.equal(partOfPage(laid, 5), 2);
  const lost = layOut({ id: 1, blocks: blocks.slice(0, 2), footnotes: [], lostPages: [2, 3] });
  assert.deepEqual(lost.parts.flat().map((i) => [i.page, !!i.lost]), [[1, false], [2, true], [3, true]]);
});

test("a footnote stands with its marker, or with the text before it", () => {
  const a = block("ar"), b = block("ar"), loose = { id: ++id } as Footnote, marked = { id: ++id } as Footnote;
  a.footnoteRefs = [{ start: 0, end: 1, label: "1", footnoteId: marked.id }];
  const laid = layOut({ id: 1, blocks: [a, b], footnotes: [loose, marked], lostPages: [] });
  assert.deepEqual([laid.notes.get(a.id), laid.notes.get(b.id)], [[marked], [loose]]);
  assert.equal(partOf(laid, loose.id), 0);
});

test("references after a text are told from it, footnote markers stay", () => {
  const from = (text: string) => referencesFrom({ text, footnoteRefs: [] });
  assert.equal(from("نص. [الملك 2]"), 3);
  assert.equal(from("(حم ت) عن أنس [صحيح الجامع 7422] (صحيح)"), 0);
  assert.equal(from("نص (د ت ن حب واللفظ له) [صحيح الترغيب 606] (صحيح)"), 2);
  assert.equal(from("قال [الملك 2] ثم قال"), 20);
  const text = "نص [الملك 2](1)";
  assert.equal(referencesFrom({ text, footnoteRefs: [{ start: 12, end: 15, label: "1", footnoteId: 1 }] }), text.length);
  assert.deepEqual(withReferences("قال [خ: 373] ثم [طبقة] قال").filter((s) => s.reference).map((s) => s.text), ["[خ: 373]"]);
});

test("a reference and the lines of one sentence run on; sentences, lists and Urdu do not", () => {
  const join = (...bs: Block[]) => paragraphs(bs).map((p) => p.blocks.length);
  assert.deepEqual(join(block("ar", "قال تعالى:"), block("ar", "مَثَلُ الَّذِينَ كَفَرُوا"), block("ar", "أَعْمَالُهُمْ كَرَمَادٍ."), block("ar", "[إبراهيم: 18]")), [1, 3]);
  assert.deepEqual(join(block("ur", "ترجمہ۔"), block("ur", "[سورۂ ملک ۲]")), [2]);
  assert.deepEqual(join(block("ar", "أولا"), block("ar", "2- ثانيا")), [1, 1]);
  assert.deepEqual(join(block("ur", "ایک"), block("ur", "دو")), [1, 1]);
  assert.ok(introduces(paragraphs([block("ar", "قال تعالى:")])[0]!));
});

test("only words can be looked up", () => {
  assert.equal(searchable("«الْمَوْتَ،"), "الموت");
  for (const none of ["ﷺ", "و", "42", ":", "Allah"]) assert.equal(searchable(none), null);
});

test("a verse alone is told from a verse in a sentence", () => {
  const verse = (text: string) => {
    const start = text.indexOf("﴿"), end = text.indexOf("﴾") + 1;
    return isVerse({ blocks: [block("ar", text, { quranSpans: [{ start, end }] })] });
  };
  assert.ok(verse("﴿قُولُوا قَوْلًا سَدِيداً﴾"));
  assert.ok(verse("﴿قُولُوا قَوْلًا سَدِيداً﴾ [الأحزاب: 70]."));
  assert.ok(!verse("كَمَا قَالَ تَعَالَى: ﴿قُولُوا قَوْلًا سَدِيداً﴾"));
  assert.ok(!isVerse({ blocks: [block("ar", "[الأحزاب: 70]")] }));
  const text = "فَأَقِمْ وَجْهَكَ لِلدِّينِ [الروم: 30]", start = text.indexOf("[") + 1;
  const bare = { blocks: [block("ar", text, { quranRefs: [{ start, end: text.length - 1, surah: 30, ayahFrom: 30, ayahTo: 30 }] })] };
  const after = (text: string) => isVerse(bare, { blocks: [block("ar", text)] });
  assert.ok(after("قال تَعَالَى:"), "printed without its brackets");
  assert.ok(!after("قال ابن كثير:"));
  assert.ok(!isVerse(bare));
});

test("a page number printed in the text is left out; other numbers and signs stay", () => {
  const blocks = [block("ar", "نص."), block("und", "8"), block("ar", "نص.", { page: 2, pageEnd: 2 }), block("und", "* * *"), block("ar", "8"), block("und", "8", { kind: "list_item" })];
  const laid = layOut({ id: 1, blocks, footnotes: [], lostPages: [] });
  const shown = laid.parts.flat().flatMap((i) => (i.lost ? [] : i.unit.blocks));
  assert.deepEqual(shown, blocks.filter((b) => b !== blocks[1]));
});
