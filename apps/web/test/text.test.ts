import assert from "node:assert/strict";
import { test } from "node:test";
import type { TocEntry } from "@almaktab/contracts";
import { chapters, excerpt, isQuiet, pieces, plainTitle, sectionAt, splitReferences, titles, withoutBullet, withoutHarakat, asPhrase, phraseIn, titleMatches, levelOf } from "../src/lib/text.ts";

const none = { ur: null, ar: null, roman: null };
const join = (e: ReturnType<typeof excerpt>) => e.pieces.map((p) => (p.hit ? `[${p.text}]` : p.text)).join("");

test("harakat go, letters stay", () => {
  assert.equal(withoutHarakat("الَّذِي خَلَقَ الْمَوْتَ"), "الذي خلق الموت");
  assert.equal(withoutHarakat("مٰلک"), "ملک");
  assert.equal(withoutHarakat("آخرت أحسن"), "آخرت أحسن");
});

test("titles fall back to the file's name, in its own script", () => {
  assert.deepEqual(titles({ ...none, ur: "• وقت", roman: "Waqt" }, "file"), { script: { text: "وقت", lang: "ur" }, roman: "Waqt" });
  assert.equal(titles(none, "احادیث").script?.text, "احادیث");
  assert.equal(titles(none, "Waqt").roman, "Waqt");
  assert.equal(plainTitle({ ...none, ar: "القواعد" }), "القواعد");
  assert.equal(withoutBullet("• زندگی"), "زندگی");
  assert.equal(withoutBullet("❄ کیا"), "کیا");
  assert.equal(withoutBullet("ﷺ"), "ﷺ");
});

test("text is cut at markers and references, and nothing is lost", () => {
  const text = "عَمَلًا.(1) [الملك 2]";
  const at = text.indexOf("("), ref = text.indexOf("[");
  const got = pieces({
    text, footnoteRefs: [{ start: at, end: at + 3, label: "1", footnoteId: 28 }],
    quranRefs: [{ start: ref, end: text.length, surah: 67, ayahFrom: 2, ayahTo: 2 }],
  });
  assert.deepEqual(got.map((p) => p.kind), ["text", "marker", "text", "reference"]);
  assert.equal(got.map((p) => (p.kind === "marker" ? "(1)" : p.text)).join(""), text);
});

test("a reference takes its square brackets along", () => {
  const text = "النص. [القواعد (ص: 13)] ثم";
  const at = text.indexOf("(ص");
  const got = pieces({ text, footnoteRefs: [], quranRefs: [{ start: at, end: at + 7, surah: 38, ayahFrom: 13, ayahTo: 13 }] });
  assert.deepEqual(got.map((p) => p.text), ["النص. ", "[القواعد (ص: 13)]", " ثم"]);
});

test("overlapping marks do not repeat text", () => {
  const got = pieces({
    text: "abcdef", footnoteRefs: [{ start: 1, end: 4, label: "1", footnoteId: null }],
    quranRefs: [{ start: 2, end: 5, surah: 1, ayahFrom: 1, ayahTo: 1 }],
  });
  assert.deepEqual(got.map((p) => p.text), ["a", "1", "ef"]);
});

test("lines that introduce or cite are quiet, sentences are not", () => {
  assert.ok(isQuiet("قال تعالى:"));
  assert.ok(isQuiet("[Surah Al-Mulk 2]"));
  assert.ok(!isQuiet("إِضَاعَةُ الْوَقْتِ أَشدُّ مِنَ الْمَوْتِ"));
});

test("references printed after a passage move out of it; those inside stay", () => {
  const ref = (text: string, raw: string) => ({ start: text.indexOf(raw), end: text.indexOf(raw) + raw.length, raw, kind: "book", grade: null, items: [] });
  const a = "الوقت سيف. [الفوائد ص31]";
  assert.deepEqual(splitReferences({ text: a, references: [ref(a, "[الفوائد ص31]")] }), { body: "الوقت سيف.", references: ["الفوائد ص31"] });
  const b = "قال [الملك 2] ثم قال";
  assert.equal(splitReferences({ text: b, references: [ref(b, "[الملك 2]")] }).body, b);
  const c = "نص [د 338] (صحيح)";
  assert.deepEqual(splitReferences({ text: c, references: [ref(c, "[د 338] (صحيح)")] }), { body: "نص", references: ["[د 338] (صحيح)"] });
  const only = "[الفوائد]";
  assert.equal(splitReferences({ text: only, references: [ref(only, only)] }).body, only);
});

test("a short text is shown whole, a long one around its first match", () => {
  const short = excerpt("aa bb\ncc", [{ start: 3, end: 5 }], 100);
  assert.equal(join(short), "aa [bb] cc");
  assert.ok(!short.cutBefore && !short.cutAfter);
  const text = `${"word ".repeat(100)}HIT ${"tail ".repeat(100)}`;
  const long = excerpt(text, [{ start: 500, end: 503 }], 200);
  assert.ok(long.cutBefore && long.cutAfter);
  assert.match(join(long), /^word .*\[HIT\] tail/);
  assert.ok(join(long).length < 230);
  assert.equal(join(excerpt(text, [{ start: 500, end: 503 }], Infinity)).length, text.length + 2);
});

test("contents are grouped by chapter at any depth", () => {
  const e = (id: number, parentId: number | null, page: number): TocEntry => ({ id, parentId, page, level: 1, title: none });
  const toc = [e(1, null, 5), e(2, null, 8), e(3, 2, 8), e(4, 3, 9), e(5, null, 20)];
  assert.deepEqual(chapters(toc).map((c) => [c.entry.id, c.sections.map((s) => [s.entry.id, s.depth])]), [[1, []], [2, [[3, 1], [4, 2]]], [5, []]]);
  assert.equal(sectionAt(toc, 10)?.id, 4);
  assert.equal(sectionAt(toc, 1), null);
});

test("a heading's level is its depth in the contents, not the printed level", () => {
  const e = (id: number, parentId: number | null): TocEntry => ({ id, parentId, page: 1, level: 5, title: none });
  const toc = [e(1, null), e(2, 1), e(3, 2), e(4, 3)];
  assert.deepEqual([1, 2, 3, 4, 0].map((id) => levelOf(toc, id)), [1, 2, 3, 3, 1]);
});

test("a title is found in any script, whatever the accents and letter forms", () => {
  const title = { ur: "عظمتِ توحید", ar: null, roman: "Azmat-e-Tawheed" };
  for (const typed of ["توحيد", "عظمت", "tawheed", "azmat e taw", "TAWHEED ", ""]) assert.ok(titleMatches(title, "", typed), typed);
  assert.ok(titleMatches({ ur: "سوالاتِ عائشہ", ar: null, roman: "Sawalaat-e-’Aaishah" }, "", "aaishah"));
  assert.ok(!titleMatches(title, "", "tawheed usool"));
});

test("a phrase goes to the search in quotation marks, and comes back without", () => {
  assert.equal(asPhrase(' انما "الاعمال '), '"انما  الاعمال"');
  assert.equal(phraseIn('"انما الاعمال"'), "انما الاعمال");
  assert.equal(phraseIn("انما الاعمال"), null);
});
