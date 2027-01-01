/** The verse, hadith or saying a teacher mentions while explaining another text: how it is found from a few words. No screens, network or database here. */
import { fold } from "@almaktab/reading";
import type { SyncSaid } from "@almaktab/contracts";
import { nearly, ready, SURAH, versesIn, wordsIn } from "./links.ts";
import { SURAHS, verseName } from "./names.ts";
import { bonesOfAll, verseTexts, versesOf, type Found } from "./quran.ts";
import type { Passage } from "./shamela.ts";
import type { StudyUnit } from "@almaktab/contracts";

export type SaidKind = SyncSaid["kind"];
/** `key` says where it is found: q:64:16, w:<book of Shamela>:<page>, or the key of a text in a book here. null: still to be chosen. */
export type Said = SyncSaid;
/** In place of a key: nothing that was found is meant, and the person's words are all there is. */
export const OWN = "own";
/** A text that can be chosen, and how it is shown afterwards. */
export interface Choice { key: string; /** The verse, or the book it stands in */ name: string; author: string | null; /** Volume and page */ ref: string | null; text: string; /** All that is known around it, to read before choosing */ around: string }
export const isChosen = (said: Said | null): boolean => !!said?.key && said.key !== OWN;
export const fromShamela = (key: string) => key.startsWith("w:");

/** What each kind is called, and what is said before anything is typed. */
export const KINDS: Record<SaidKind, { one: string; icon: "book" | "speech" | "person"; field: string; how: string }> = {
  quran: { one: "verse", icon: "book", field: "Words, or surah and number", how: "Type a few words without harakat, or the surah and number, such as baqarah 255. The whole Qur’an is searched, also without internet." },
  hadith: { one: "hadith", icon: "speech", field: "Arabic words of the hadith", how: "Type three or four Arabic words you remember, without harakat. Your books are searched, then Shamela. Only these words are sent, never your note." },
  saying: { one: "saying", icon: "person", field: "Arabic words of the saying", how: "Type three or four Arabic words of what a Companion or scholar said. Your books are searched, then Shamela. Only these words are sent, never your note." },
};

// --- verses ---

const digits = (text: string) => text.replace(/[٠-٩۰-۹]/g, (d) => String(d.codePointAt(0)! & 0xf));
/** Names in our letters, however someone writes them: baqara, al-Baqarah, Bakarah. */
const latin = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^a-z\s-]/g, "").trim().replace(/^(?:surah?|surat)[\s-]+/, "").replace(/^(?:al|aal|an|ar|as|ash|at|ad|adh|az)[\s-]+/, "").replace(/[^a-z]/g, "");
const skeleton = (name: string) => name.replace(/q/g, "k").replace(/([gkdts])h/g, "$1").replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1").replace(/(?<=..)h$/, "");
const NAMES = SURAHS.map((n) => { const own = latin(n); return { own, bones: skeleton(own) }; });
function surahsCalled(name: string): number[] {
  if (/\p{Script=Arabic}/u.test(name)) { const n = SURAH.get(fold(name).replace(/^سوره /, "")); return n ? [n] : []; }
  const own = latin(name);
  if (own.length < 2) return [];
  for (const same of [(n: (typeof NAMES)[number]) => n.own === own, (n: (typeof NAMES)[number]) => own.length > 2 && n.own.startsWith(own), (n: (typeof NAMES)[number]) => n.bones.length > 1 && n.bones === skeleton(own)]) {
    const found = NAMES.flatMap((n, i) => (same(n) ? [i + 1] : []));
    if (found.length) return found.slice(0, 4);
  }
  return [];
}

/** The same letter to the ear: س and ص, ت and ط. What is heard in a lesson is often written with the other one. */
const sound = (text: string) => text.replace(/[صث]/g, "س").replace(/ض/g, "د").replace(/ط/g, "ت").replace(/[ظذ]/g, "ز").replace(/ق/g, "ك").replace(/ح/g, "ه");
const bonesIn = (typed: string) => fold(typed).split(" ").map((w) => w.replace(/ا/g, "")).filter(Boolean).join(" ");
let lines: { as: string[]; heard: string[] } | null = null;
/** Each verse as it is compared; made when it is first needed. */
const index = () => lines ??= (() => { const as = verseTexts().map((v) => ` ${bonesOfAll(v.text, true).replace(/ +/g, " ").trim()} `); return { as, heard: as.map(sound) }; })();
/** Where the words begin in a line, in front of them nothing but و ف ب ل ك: فاتقوا is found by اتقوا. */
function placeIn(line: string, words: string): number {
  for (let at = line.indexOf(words); at >= 0; at = line.indexOf(words, at + 1)) if (/^[وفبلك]{0,2}$/.test(line.slice(line.lastIndexOf(" ", at - 1) + 1, at)) && line[at] !== " ") return at;
  return -1;
}

const textFrom = ({ surah, from, to }: Found) => verseTexts().filter(({ verse }) => verse.surah === surah && verse.ayah >= from && verse.ayah <= to).map((v) => v.text).join(" ۝ ");
/** A verse, or several that follow each other; null when there is none of that number. */
export function verseChoice(found: Found): Choice | null {
  const text = textFrom(found);
  return text ? { key: `q:${found.surah}:${found.from}${found.to > found.from ? `-${found.to}` : ""}`, name: verseName({ verse: { surah: found.surah, ayahFrom: found.from, ayahTo: found.to } })!, author: null, ref: null, text, around: text } : null;
}
export function verseOfKey(key: string): Found | null {
  const m = /^q:(\d+):(\d+)(?:-(\d+))?$/.exec(key);
  return m ? { surah: Number(m[1]), from: Number(m[2]), to: Number(m[3] ?? m[2]) } : null;
}
export interface VersesFound { verses: Choice[]; /** How many there are in all */ many: number; /** A surah was named, but not which verse of it */ number: boolean }
const MOST = 12;
/** Verses by a surah and a number, or by words that stand in them one after the other. */
export function findVerses(typed: string): VersesFound {
  const text = digits(typed).trim(), none: VersesFound = { verses: [], many: 0, number: false };
  const m = /^(\D*?)\s*(\d{1,3})(?:\s*[:.,/ ]\s*(\d{1,3}))?(?:\s*[-–]\s*(\d{1,3}))?$/.exec(text);
  const all = (found: Found[]): VersesFound => { const verses = found.slice(0, MOST).flatMap((f) => verseChoice(f) ?? []); return { verses, many: Math.max(verses.length, found.length > MOST ? found.length : 0), number: false }; };
  if (m) {
    const name = m[1]!.replace(/(?:ayah?|ayat|verse|no|رقم|الآية|آية|اية)\.?\s*$/i, "").replace(/[\s:,-]+$/, ""), from = Number(m[3] ?? (name ? m[2] : 0));
    const surahs = name ? surahsCalled(name) : [Number(m[2])];
    if (from) return all(surahs.map((surah) => ({ surah, from, to: Math.min(Math.max(from, Number(m[4] ?? from)), from + 9) })));
    return { ...none, number: Number(m[2]) >= 1 && Number(m[2]) <= 114 };
  }
  if (!/\p{Script=Arabic}/u.test(text)) return { ...none, number: surahsCalled(text).length > 0 };
  const words = bonesIn(text);
  if (words.replace(/ /g, "").length < 3) return none;
  for (const [all_, own] of [[index().as, words], [index().heard, sound(words)]] as const) {
    const found = all_.flatMap((line, i) => (placeIn(line, own) >= 0 ? [i] : []));
    if (found.length) return all(found.map((i) => { const { surah, ayah } = verseTexts()[i]!.verse; return { surah, from: ayah, to: ayah }; }));
  }
  const over = versesOf(typed); // words that run from one verse into the next
  if (over.length) return all(over);
  if (surahsCalled(text).length) return { ...none, number: true };
  if (words.split(" ").length < 3) return none;
  // a word left out or another put in its place
  return all(verseTexts().map(({ verse, text: t }) => ({ verse, how: fits(typed, t) })).filter((v) => v.how >= 0.75).sort((a, b) => b.how - a.how).slice(0, 5).map(({ verse }) => ({ surah: verse.surah, from: verse.ayah, to: verse.ayah })));
}
/** A verse written out within a note; null when there is none, or when it could be several. Not one that `unit`, which the note is on, has itself. */
export function verseWithin(note: string, unit: StudyUnit | null): Choice | null {
  for (const piece of note.match(/[\u0600-\u06FF][\u0600-\u06FF\s]*/g) ?? []) {
    if (piece.trim().split(/\s+/).length < 3) continue;
    const found = versesOf(piece);
    if (found.length !== 1) continue;
    const [v] = found;
    if (unit && versesIn(unit).some((o) => o.surah === v!.surah && o.from <= v!.to && v!.from <= o.to)) continue;
    return verseChoice(v!);
  }
  return null;
}

// --- hadith and sayings ---

/** How much of what was typed stands close together in a text, 0 to 1. Words of every chain count little. */
export function fits(typed: string, text: string): number {
  const own = wordsIn(typed), { weights, weight } = ready(own), words = wordsIn(text);
  let best = 0;
  if (!weight) return 0;
  for (let i = 0; i < words.length && best < 1; i++) {
    const near = words.slice(i, i + own.length * 2);
    best = Math.max(best, own.reduce((sum, w, k) => sum + (near.some((x) => nearly(w, x)) ? weights[k]! : 0), 0) / weight);
  }
  return best;
}
/** From here on a text has what was typed. Shamela answers nonsense too: what it found for that stayed below. */
export const FITS = 0.7;
/** Enough to search for: one word alone is everywhere. */
export const isEnough = (typed: string) => { const words = wordsIn(typed).filter((w) => /\p{Script=Arabic}/u.test(w)); return words.length > 1 && words.join("").length > 5; };

/** Of a passage only what is said in it, when it stands in quotation marks: a page can have several hadith. */
export function coreOf(text: string, typed: string): string {
  const quoted = [...text.matchAll(/«([^«»]+)»|"([^"]+)"|“([^”]+)”/g)].map((m) => (m[1] ?? m[2] ?? m[3])!.trim()).filter((q) => fits(typed, q) >= FITS);
  if (quoted.length) return quoted.sort((a, b) => b.length - a.length)[0]!;
  // it is cut off before the marks are closed
  const open = /(?:«|"|“|[:：]\s*[(\[])([^«»"“”()[\]]+)$/.exec(text)?.[1]?.trim();
  return open && fits(typed, open) >= FITS ? `${open} …` : text.replace(/^[\s،,.؛:)\]»"]+/, "");
}
/** The title of a chapter names a hadith, but is not it. Folded. */
const CHAPTER = /^(?:\d+ )*(?:باب|كتاب|فصل) /;
const MAIN = /^(?:صحيح (?:البخاري|مسلم)|سنن (?:أبي داود|الترمذي|النسائي|ابن ماجه)|الجامع الكبير|موطأ|مسند أحمد)/;
/** What of Shamela's answer has the words, the great collections first, and no wording twice. */
export function passagesFor(typed: string, found: Passage[]): Choice[] {
  const seen = new Set<string>(), out: (Choice & { rank: number })[] = [];
  for (const p of found) {
    if (fits(typed, p.text) < FITS) continue;
    const text = coreOf(p.text, typed), same = fold(text).replace(/[ا ]/g, "");
    if (seen.has(same)) continue;
    seen.add(same);
    out.push({ key: `w:${p.book}:${p.page}`, name: p.title, author: p.author, ref: p.ref, text, around: p.text, rank: CHAPTER.test(fold(text)) ? 2 : MAIN.test(p.title) ? 0 : 1 });
  }
  const books = new Set<string>(); // another edition of a book says the same
  return out.sort((a, b) => a.rank - b.rank).filter((c) => { const book = fold(c.name.split(" - ")[0]!); return !books.has(book) && books.add(book); }).slice(0, 6).map(({ rank: _, ...c }) => c);
}
/** Which words of a text were typed, to show them in it. */
export function litIn(text: string, typed: string): { text: string; lit: boolean }[] {
  const own = wordsIn(typed), heard = own.map(sound);
  return text.split(" ").filter(Boolean).map((word) => { const w = wordsIn(word)[0]; return { text: word, lit: !!w && own.some((o, i) => nearly(o, w) || (w.length > 2 && heard[i] === sound(w))) }; });
}
/** The book of Shamela and its page that a passage was found on. */
export function pageOfPassage(key: string): { book: number; page: number } | null {
  const m = /^w:(\d+):(\d+)$/.exec(key);
  return m ? { book: Number(m[1]), page: Number(m[2]) } : null;
}
