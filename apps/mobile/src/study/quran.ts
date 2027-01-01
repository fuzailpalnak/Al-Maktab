/** Which verse some words are. The text is that of the Tanzil Project, see quran-text.ts. */
import { fold } from "@almaktab/reading";
import { QURAN } from "./quran-text.ts";

export interface Verse { surah: number; ayah: number }

/** Letters without alif and spaces: books differ in السموات and السماوات, يا أيها and يأيها. */
export const bones = (text: string) => fold(text).replace(/[ا\s\d]/g, "");
/** The same for the whole text at once. Its letters are few and known, and this is many times faster than letter by letter; a test holds the two together. */
export const bonesOfAll = (text: string, spaces = false) => text.replace(spaces ? /[ءآأإا]/g : /[ءآأإا ]/g, "").replace(/ؤ/g, "و").replace(/[ئى]/g, "ي").replace(/ة/g, "ه");

const BASMALAH = "بسم الله الرحمن الرحيم ";
interface Index { letters: string; /** Where each verse begins in `letters` */ starts: number[]; verses: Verse[] }
let made: Index | null = null;
/** Made when it is first needed. */
function index(): Index {
  if (made) return made;
  const starts: number[] = [], verses: Verse[] = [], parts: string[] = [];
  let at = 0;
  for (const line of QURAN.split("\n")) {
    const m = /^(\d+)\|(\d+)\|(.+)$/.exec(line);
    if (!m) continue;
    const surah = Number(m[1]), ayah = Number(m[2]);
    // it stands before the first verse of every surah, and is a verse only of the first
    const letters = bonesOfAll(ayah === 1 && surah > 1 && m[3]!.startsWith(BASMALAH) ? m[3]!.slice(BASMALAH.length) : m[3]!);
    starts.push(at); verses.push({ surah, ayah }); parts.push(letters);
    at += letters.length;
  }
  return made = { letters: parts.join(""), starts, verses };
}
export const allVerses = (): { verse: Verse; letters: string }[] => { const { letters, starts, verses } = index(); return verses.map((verse, i) => ({ verse, letters: letters.slice(starts[i], starts[i + 1]) })); };

let texts: { verse: Verse; text: string }[] | null = null;
/** Every verse as it is written, in order, without the basmalah before the first. */
export const verseTexts = () => texts ??= QURAN.split("\n").flatMap((line) => {
  const m = /^(\d+)\|(\d+)\|(.+)$/.exec(line);
  if (!m) return [];
  const surah = Number(m[1]), ayah = Number(m[2]), text = m[3]!;
  return [{ verse: { surah, ayah }, text: ayah === 1 && surah > 1 && text.startsWith(BASMALAH) ? text.slice(BASMALAH.length) : text }];
});

const LEAST = 10; // letters: shorter ones are found by chance
const MOST = 4; // places: what is said more often says nothing about which verse it is
/** The verses from the first to the last that these letters stand in, for each place they are found. Empty when there are none or too many. */
function placesOf(letters: string): { from: number; to: number }[] {
  if (letters.length < LEAST) return [];
  const { letters: all, starts } = index(), found: { from: number; to: number }[] = [];
  const verseAt = (at: number) => { let low = 0, high = starts.length - 1; while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid]! <= at) low = mid; else high = mid - 1; } return low; };
  for (let at = all.indexOf(letters); at >= 0; at = all.indexOf(letters, at + 1)) {
    if (found.length === MOST) return [];
    found.push({ from: verseAt(at), to: verseAt(at + letters.length - 1) });
  }
  return found;
}

export interface Found { surah: number; from: number; to: number }
/** Which verses a quotation is. A misprint at one end does not hide the rest of it. */
export function versesOf(quotation: string): Found[] {
  const { verses } = index(), out: Found[] = [];
  for (const piece of quotation.split(/\.\.+|…|[()[\]*۞]|إلى قوله|الى قوله|إلى آخر/)) {
    const words = fold(piece).split(" ").filter((w) => w && !/^\d+$/.test(w));
    let places = placesOf(bones(words.join(" ")));
    for (let cut = 1; !places.length && cut <= 3 && words.length - cut >= 4; cut++) places = [...placesOf(bones(words.slice(cut).join(" "))), ...placesOf(bones(words.slice(0, -cut).join(" ")))];
    if (!places.length && words.length >= 10) { const half = words.length >> 1; places = [...placesOf(bones(words.slice(0, half).join(" "))), ...placesOf(bones(words.slice(half).join(" ")))]; }
    for (const { from, to } of places) {
      const a = verses[from]!, b = verses[to]!;
      if (a.surah === b.surah && !out.some((v) => v.surah === a.surah && v.from === a.ayah && v.to === b.ayah)) out.push({ surah: a.surah, from: a.ayah, to: b.ayah });
    }
  }
  return out;
}
