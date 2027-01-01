/**
 * Which texts are the same: a hadith in Sahih al-Bukhari with its chain, and three words of it in another book. Only the wording
 * decides, laid side by side word by word. No screens and no database here. test/links.test.ts holds it to a few hundred real pairs.
 */
import type { StudyUnit } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { bones, versesOf } from "./quran.ts";

/** Said about people, not part of a text. Folded, as everything below. */
const HONORIFICS = /(?<= )(?:صلي الله (?:تعالي )?(?:و ?ملايكته )?عليه (?:و ?علي )?(?:و ??اله )?(?:و ?صحبه )?و ?سلم|عليه (?:الصلاه و ?)?السلام|رضي الله (?:تبارك و ?)?(?:تعالي )?عن(?:هما|هم|هن|ه|ها)|رحم(?:ه|ها|هم) الله(?: تعالي)?|عز و ?جل|تبارك و ?تعالي|سبحانه و ?تعالي)(?= )/g;
/** Where a book prints a second version after the first. */
const VERSIONS = /(?:هذا لفظ|ولفظ|وفي لفظ|وفي روايه|وفي الروايه|ولمسلم|وللبخاري)[^:\n]{0,40}:/;
/** A printed reference or a remark of the editor: brackets with a number or a source in them. */
const REFERENCES = /\[[^\]]*(?:\d|[٠-٩۰-۹]|رواه|متفق|صحيح|حسن|ضعيف)[^\]]*\]|\((?:رواه|متفق|صحيح|حسن|ضعيف)[^)]*\)|\([^()]*(?:^|[\s(])[جص]\s*[.:]?\s*[\d٠-٩۰-۹][^()]*\)/g;
/** Said in so many texts that sharing it means nothing. Folded. */
const FORMULAS = /(?<= )(?:(?:و ?|ف ?)?(?:ا|ي|ت|ن)?شهدوا? (?:ان )?)?(?:ان )?(?:لا اله الا (?:الله|هو|انت)|(?:و ?)?(?:ان |اشهد ان )?(?:سيدنا )?محمدا (?:عبده و ?رسوله|رسول الله|عبد الله و ?رسوله))(?: وحده لا شريك له)?(?= )|(?<= )(?:الذين )?امنوا و ?عملوا الصالحات(?= )|(?<= )(?:و ?)?(?:سبحان الله|الحمد لله(?: رب العالمين)?|الله اكبر|بسم الله الرحمن الرحيم)(?= )/g;
/** Words of every chain. They say little about which hadith it is. */
const COMMON = new Set(("قال قالت قالوا فقال فقالت يقول تقول قيل عن ان انه انها انهم بن ابن ابي ابو ابا ام بنت عبد رسول الله النبي نبي حدثنا حدثني حدثه حدثهم اخبرنا اخبرني اخبره انبانا سمعت سمع سمعه يحدث روي رواه "
  + "هريره عباس عمر عمرو انس مالك عايشه جابر مسعود سعيد الخدري موسي الاشعري ذر معاذ جبل علي طالب محمد احمد يحيي سفيان شعبه الزهري شهاب نافع قتاده هشام عروه ابيه امير المومنين ايضا يا في من ما و").split(" "));

/** The Arabic of a text as words to compare, one list for each version that is printed. */
export function wordings(unit: Pick<StudyUnit, "lang" | "lines">): string[][] {
  if (unit.lang !== "ar") return [];
  const own = unit.lines.filter((l) => !l.quiet), text = (own.length ? own : unit.lines).map((l) => l.text).join("\n").replace(REFERENCES, " ");
  return text.split(VERSIONS).map(wordsIn).filter((w) => w.length > 2);
}
export const wordsIn = (text: string): string[] => ` ${fold(text)} `.replace(HONORIFICS, " ").split(" ").filter((w) => w && !/^\d+$/.test(w));

/** و and ف before a word are often another narrator's. */
const stem = (w: string) => (w.length > 3 && (w[0] === "و" || w[0] === "ف") ? w.slice(1) : w);
/**
 * How much of a word is the same: all, or nearly all when only a weak letter or one before the word was added (طلق and طليق). Never
 * when one letter stands for another: يصوم and يقوم are two hadith.
 */
function alike(a: string, b: string): number {
  if (a === b) return 1;
  const [less, more] = a.length < b.length ? [a, b] : [b, a];
  if (less.length < 3 || more.length - less.length > 2) return 0;
  if (more === `ال${less}`) return 0.8;
  if (more.length - less.length !== 1) return 0;
  let i = 0;
  while (i < less.length && less[i] === more[i]) i++;
  if (less.slice(i) !== more.slice(i + 1)) return 0;
  return (i === 0 ? "وفبلك" : "اويه").includes(more[i]!) ? 0.8 : 0;
}
/** The same word, perhaps spelled in another way or with a letter before it. */
export const nearly = (a: string, b: string) => alike(stem(a), stem(b)) > 0;
const weigh = (w: string): number => (COMMON.has(w) ? 0.25 : 1);

/** A wording made ready to be compared often. */
export interface Ready { words: string[]; weights: number[]; weight: number; groups: string[] }
export function ready(words: string[]): Ready {
  const own = words.map(stem), weights = own.map(weigh), groups = new Set<string>(), line = ` ${words.join(" ")} `;
  for (const m of line.matchAll(FORMULAS)) {
    const first = line.slice(0, m.index).split(" ").length - 2 + (m.index ? 1 : 0), many = m[0].trim().split(" ").length;
    for (let i = first; i < first + many; i++) weights[i] = Math.min(weights[i] ?? 0, 0.25);
  }
  // groups of three only find who may be alike: those of chains alone find everyone
  for (let i = 0; i + 2 < own.length; i++) if (weights[i]! + weights[i + 1]! + weights[i + 2]! > 1) groups.add(`${own[i]} ${own[i + 1]} ${own[i + 2]}`);
  return { words: own, weights, weight: weights.reduce((a, b) => a + b, 0), groups: [...groups] };
}

const SKIP = 0.35; // what a word costs that only one of them has
export interface Shared { /** How much of the shorter text stands in the longer one, 0 to 1 */ share: number; /** Words of the shorter one that do not; those of chains count little */ missing: number; /** Words the shorter one has */ of: number }
/**
 * The best run of words that go together in the same order, with small gaps. A chain before it or more text after it does no harm.
 */
export function shared(a: Ready, b: Ready): Shared {
  const [short, long] = a.weight <= b.weight ? [a, b] : [b, a], n = long.words.length;
  let above = new Float64Array(n + 1), kept = new Float64Array(n + 1), row = new Float64Array(n + 1), mine = new Float64Array(n + 1), best = 0, most = 0;
  for (let i = 0; i < short.words.length; i++) {
    const w = short.words[i]!, own = short.weights[i]!;
    row[0] = 0; mine[0] = 0;
    for (let j = 1; j <= n; j++) {
      const same = alike(w, long.words[j - 1]!) * own, other = long.weights[j - 1]!;
      let score = 0, sum = 0;
      if (same > 0) { score = above[j - 1]! + same; sum = kept[j - 1]! + same; }
      const drop = above[j]! - SKIP * own, skip = row[j - 1]! - SKIP * other, change = above[j - 1]! - SKIP * Math.max(own, other);
      if (drop > score) { score = drop; sum = kept[j]!; }
      if (skip > score) { score = skip; sum = mine[j - 1]!; }
      if (change > score) { score = change; sum = kept[j - 1]!; }
      row[j] = score; mine[j] = sum;
      if (score > best) { best = score; most = sum; }
    }
    [above, row] = [row, above]; [kept, mine] = [mine, kept];
  }
  return { share: short.weight ? most / short.weight : 0, missing: short.weight - most, of: short.weight };
}

/** "same": linked without asking. "ask": they may be, and only a person can tell. */
export type Verdict = "same" | "ask";
/**
 * من صام رمضان and من قام رمضان are two hadith with one word between them. So a short text is linked by itself only when no word of
 * its own is missing; in a long one, some may differ, as narrations do.
 */
export function judge({ share, missing, of }: Shared): Verdict | null {
  if (of >= 4 && (missing < 1 || (of >= LONG && share >= 0.7))) return share >= 0.7 ? "same" : null;
  return of >= 3 && share >= 0.55 ? "ask" : null;
}
const LONG = 14;
/** The most that any versions of two texts share. */
export function compare(a: Ready[], b: Ready[]): { verdict: Verdict; share: number } | null {
  let best: { verdict: Verdict; share: number } | null = null;
  for (const x of a) for (const y of b) {
    const found = shared(x, y), verdict = judge(found);
    if (verdict && (!best || (best.verdict === "ask" && verdict === "same") || (best.verdict === verdict && found.share > best.share))) best = { verdict, share: found.share };
  }
  return best;
}

/**
 * Which of the `words` of a text stand in another one too, in the same order, to show how the two differ. `from` and `to` are where
 * the part begins and ends that they share: a long chain before it need not be shown. References, honorifics and the words of every
 * chain do not count as different, so that the one word stands out that makes another hadith.
 */
export function beside(words: string[], other: string[]): { same: boolean[]; from: number; to: number } {
  const pieces = (list: string[]) => {
    const cited = [...list.join(" ").matchAll(REFERENCES)].map((m) => [m.index, m.index + m[0].length] as const);
    let begins = 0;
    const all = list.flatMap((w, at) => { const here = begins; begins += w.length + 1; return cited.some(([a, b]) => here >= a && here < b) ? [] : [{ w, at }]; }).flatMap(({ w, at }) => fold(w).split(" ").filter(Boolean).map((text) => ({ text, at })));
    let line = " ";
    const starts = all.map((p) => { const at = line.length; line += `${p.text} `; return at; });
    const said = [...line.matchAll(HONORIFICS)].map((m) => [m.index, m.index + m[0].length] as const);
    return all.filter((_, i) => !said.some(([a, b]) => starts[i]! >= a && starts[i]! < b)).map((p) => ({ ...p, weight: weigh(stem(p.text)) }));
  };
  const a = pieces(words), b = pieces(other), wide = b.length + 1, sum = new Float64Array((a.length + 1) * wide), different = new Set<number>();
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    const both = nearly(a[i]!.text, b[j]!.text) ? sum[(i + 1) * wide + j + 1]! + a[i]!.weight : 0;
    sum[i * wide + j] = Math.max(both, sum[(i + 1) * wide + j]!, sum[i * wide + j + 1]!);
  }
  const shares: number[] = [];
  for (let i = 0, j = 0; i < a.length;) {
    const { text, at, weight } = a[i]!;
    if (j < b.length && nearly(text, b[j]!.text) && sum[i * wide + j] === sum[(i + 1) * wide + j + 1]! + weight) { if (weight === 1) shares.push(at); i++; j++; }
    else if (j < b.length && sum[i * wide + j] === sum[i * wide + j + 1]) j++;
    else { if (weight === 1) different.add(at); i++; }
  }
  return { same: words.map((_, i) => !different.has(i)), from: shares[0] ?? 0, to: shares.at(-1) ?? words.length - 1 };
}

// --- verses ---

const SURAHS = ("الفاتحة البقرة آل_عمران النساء المائدة الأنعام الأعراف الأنفال التوبة يونس هود يوسف الرعد إبراهيم الحجر النحل الإسراء الكهف مريم طه الأنبياء الحج المؤمنون النور الفرقان الشعراء النمل القصص العنكبوت "
  + "الروم لقمان السجدة الأحزاب سبأ فاطر يس الصافات ص الزمر غافر فصلت الشورى الزخرف الدخان الجاثية الأحقاف محمد الفتح الحجرات ق الذاريات الطور النجم القمر الرحمن الواقعة الحديد المجادلة الحشر الممتحنة الصف الجمعة "
  + "المنافقون التغابن الطلاق التحريم الملك القلم الحاقة المعارج نوح الجن المزمل المدثر القيامة الإنسان المرسلات النبأ النازعات عبس التكوير الانفطار المطففين الانشقاق البروج الطارق الأعلى الغاشية الفجر البلد الشمس الليل "
  + "الضحى الشرح التين العلق القدر البينة الزلزلة العاديات القارعة التكاثر العصر الهمزة الفيل قريش الماعون الكوثر الكافرون النصر المسد الإخلاص الفلق الناس").split(" ");
/** The same names as services/extractor (extract/citations.py) knows: also without the article, and the other names of some. */
export const SURAH = new Map<string, number>();
SURAHS.forEach((name, i) => SURAH.set(fold(name.replace("_", " ")), i + 1));
for (const [name, n] of Object.entries({ "براءة": 9, "بني اسرائيل": 17, "المؤمن": 40, "حم السجدة": 41, "القتال": 47, "الدهر": 76, "الانشراح": 94, "اللهب": 111, "تبت": 111, "التوحيد": 112 })) SURAH.set(fold(name), n);
for (const [name, n] of [...SURAH]) if (name.startsWith("ال") && name.length > 3 && !SURAH.has(name.slice(2))) SURAH.set(name.slice(2), n);

export interface Verses { surah: number; from: number; to: number; /** The text is this verse and nothing else, or little */ own: boolean }
const REFERENCE = /[[(]\s*(?:سورة\s+)?([^[\]():\d٠-٩۰-۹]{1,30}?)\s*[:：]\s*(?:من الآية\s*|الآية\s*)?([\d٠-٩۰-۹]{1,3})(?:\s*[-–،,]\s*([\d٠-٩۰-۹]{1,3}))?\s*[\])]/g;
const number = (digits: string) => Number(digits.replace(/[٠-٩۰-۹]/g, (d) => String(d.codePointAt(0)! & 0xf)));
const QUOTED = /[﴿{]([^﴿﴾{}]+)[﴾}]/g;
/** Where God's words begin that are not set in brackets. */
const INTRODUCED = /(?:قال|قول|يقول|قوله|لقوله|بقوله|كقوله)\s+(?:الله\s+)?(?:تعالى|عز\s+و\s?جل|سبحانه(?:\s+وتعالى)?|تبارك\s+وتعالى)\s*:\s*([^«»"[(﴿{\n]+)/g;
/**
 * The verses a text quotes: known by their words, and by the surah and number printed after them only where the words do not tell.
 * Books misprint numbers more often than words. Where the same words stand in several places, the number says which is meant.
 */
export function versesIn(unit: Pick<StudyUnit, "lang" | "verse" | "lines" | "reference">): Verses[] {
  if (unit.lang !== "ar") return [];
  const text = unit.lines.map((l) => l.text).join("\n").replace(/[\u064B-\u0652\u0670]/g, ""), out: Omit<Verses, "own">[] = [], known: number[] = []; // where quotations end that were found
  const printed = [...`${text} ${unit.reference ?? ""}`.matchAll(REFERENCE)].flatMap((m) => {
    const surah = SURAH.get(fold(m[1]!).replace(/^سوره /, "")), a = number(m[2]!), b = m[3] ? number(m[3]) : a;
    return surah && a >= 1 && Math.max(a, b) <= 286 ? [{ at: m.index, surah, from: Math.min(a, b), to: Math.max(a, b) }] : [];
  });
  const after = (end: number) => printed.find((r) => end <= r.at && r.at - end < 12);
  let quoted = 0; // letters of all quotations that were found
  const add = (v: Omit<Verses, "own">) => { if (!out.some((o) => o.surah === v.surah && o.from === v.from && o.to === v.to)) out.push({ surah: v.surah, from: v.from, to: v.to }); };
  const take = (words: string, end: number): boolean => {
    const all = versesOf(words), said = after(end), meant = said && all.filter((v) => v.surah === said.surah && v.from <= said.to && said.from <= v.to), found = meant?.length ? meant : all;
    for (const v of found) add(v);
    if (found.length) { quoted += bones(words).length; known.push(end); }
    return found.length > 0;
  };
  for (const m of text.matchAll(QUOTED)) take(m[1]!, m.index + m[0].length);
  for (const m of text.matchAll(INTRODUCED)) {
    const words = m[1]!.split(/\s+/).filter(Boolean), begins = m.index + m[0].length - m[1]!.length;
    // it is not said where the verse ends: as much of it as is one
    for (const many of [words.length, 20, 12, 8, 5]) if (many <= words.length && take(words.slice(0, many).join(" "), begins + words.slice(0, many).join(" ").length)) break;
  }
  if (unit.verse && !out.length) { const own = unit.lines.filter((l) => !l.quiet).map((l) => l.text).join(" "); if (!take(own, text.length)) add({ surah: unit.verse.surah, from: unit.verse.ayahFrom, to: unit.verse.ayahTo }); }
  for (const r of printed) if (!known.some((end) => after(end) === r)) add(r);
  const all = bones(text.replace(REFERENCE, " ").replace(REFERENCES, " ").replace(/(?:قال|يقول|قوله|لقوله)\s+(?:الله\s+)?(?:تعالى|عز\s+و\s?جل|سبحانه)/g, " ")).length;
  const own = !!unit.verse || (quoted > 0 && quoted >= all * 0.75);
  return out.map((v) => ({ ...v, own }));
}

// --- one text against many ---

export interface Wording { key: string; versions: string[][]; verses: Verses[] }
export interface Link { key: string; verdict: Verdict; share: number }
/** Texts that others are held against. What shares nothing with them costs next to nothing. */
export class Finder {
  readonly #texts: { key: string; versions: Ready[]; verses: Verses[] }[];
  readonly #groups = new Map<string, number[]>();
  readonly #surahs = new Map<number, number[]>();

  constructor(texts: Wording[]) {
    this.#texts = texts.map((t) => ({ key: t.key, versions: t.versions.map(ready), verses: t.verses }));
    const add = <K>(map: Map<K, number[]>, key: K, at: number) => { const list = map.get(key); if (!list) map.set(key, [at]); else if (list.at(-1) !== at) list.push(at); };
    this.#texts.forEach((t, at) => { for (const v of t.versions) for (const g of v.groups) add(this.#groups, g, at); for (const v of t.verses) add(this.#surahs, v.surah, at); });
  }
  find({ key, versions, verses }: Wording): Link[] {
    const own = versions.map(ready), common = new Map<number, number>(), out = new Map<string, Link>();
    for (const g of new Set(own.flatMap((v) => v.groups))) for (const at of this.#groups.get(g) ?? []) common.set(at, (common.get(at) ?? 0) + 1);
    for (const [at, n] of common) {
      const t = this.#texts[at]!;
      if (t.key === key || (n < 2 && Math.min(...own.map((v) => v.groups.length), ...t.versions.map((v) => v.groups.length)) > 6)) continue; // one group in common is chance, but in a short text
      const found = compare(own, t.versions);
      // a verse stands in the other text or it does not: that is no question
      if (found && !(found.verdict === "ask" && (verses.some((v) => v.own) || t.verses.some((v) => v.own)))) out.set(t.key, { key: t.key, ...found });
    }
    for (const v of verses) for (const at of this.#surahs.get(v.surah) ?? []) {
      const t = this.#texts[at]!;
      if (t.key !== key && t.verses.some((o) => (o.own || v.own) && o.surah === v.surah && o.from <= v.to && v.from <= o.to)) out.set(t.key, { key: t.key, verdict: "same", share: 1 });
    }
    return [...out.values()];
  }
}
