/** What a note hangs on, and which notes belong where. No screens and no database here, so the tests run it directly. */
import type { StudyBook, StudySection, StudyUnit } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";
import { nearly } from "./links.ts";
import type { Said } from "./said.ts";
import { sectionTitle, titleOf } from "./names.ts";

/** Someone a book is studied under. */
export interface Teacher { /** The notebook new notes go in */ id: string; /** All notebooks under this name: older apps began several */ ids: string[]; name: string; notes: number; /** The last lesson */ at: number }

export interface Note {
  id: string;
  /** The notebooks it stands in, one of each teacher, the first being the one it was begun in. */
  notebooks: string[];
  /** The book it was written in; its text may stand in others too. */
  bookId: number;
  /** Key of the text or section, permanent across extractions and shared between books (t:…). */
  target: string;
  /** Words from..to of the text, counted from 0; null for the whole of it. */
  from: number | null;
  to: number | null;
  /** Those words as printed: finds them again when another book prints the text differently. */
  quote: string;
  /** What the text is called or begins with, so that a note can be listed without its book. */
  heading: string;
  body: string;
  createdAt: number;
  /** The names on those notebooks, each once. */
  teachers: string[];
  /** The verse, hadith or saying this note is about, which a teacher mentioned at its place in the book. */
  said: SaidHere | null;
  /** Set when it stands here only because its text was mentioned: where it was written. `target` is then the mentioned text. */
  mentionedAt?: { target: string; heading: string; quote: string };
  /** The title it was written under, when this phone knows; `sure` when it was kept with the note, and not taken from the first place its text stands at. */
  place: { key: string; title: string; lang: string; sure: boolean } | null;
  /** The key its text has in its own book, when `target` is that of the same text here. */
  origin?: string;
}
/** Whether it stands under this title of this book only because the text is the same, or was mentioned: it was written somewhere else. */
export const isReference = (n: Pick<Note, "bookId" | "mentionedAt" | "place">, bookId: number, section: string): boolean =>
  !!n.mentionedAt || n.bookId !== bookId || !!n.place?.sure && n.place.key !== section;
/** Where to open the book a note was written in. */
export const originOf = (n: Pick<Note, "mentionedAt" | "origin" | "target">) => n.mentionedAt?.target ?? n.origin ?? n.target;
/** Notes that were written under the same title of the same book together, the one written last first. */
export function byPlace(notes: Note[]): Note[][] {
  const places = new Map<string, Note[]>();
  for (const n of [...notes].sort((a, b) => b.createdAt - a.createdAt)) { const key = `${n.bookId} ${n.place?.key ?? ""}`; places.set(key, [...places.get(key) ?? [], n]); }
  return [...places.values()];
}
/** With what this phone knows of it: null until it was found again on a new phone, or when it is still to be chosen. */
export interface SaidHere extends Said { text: { name: string; author: string | null; ref: string | null; text: string } | null }

export interface Range { from: number; to: number }

export const isSection = (target: string) => target.startsWith("s:");
export const wordsOfLine = (text: string) => text.split(" ").filter(Boolean);
export const wordsOf = (unit: Pick<StudyUnit, "lines">) => unit.lines.flatMap((l) => wordsOfLine(l.text));
/** A word without the punctuation around it. */
export const bare = (word: string) => word.replace(/^[\s"'«»﴿﴾()[\]{}.,:;!?،؛؟۔…-]+|[\s"'«»﴿﴾()[\]{}.,:;!?،؛؟۔…-]+$/g, "");
export const quoteOf = (words: string[], { from, to }: Range) => bare(words.slice(from, to + 1).join(" "));

/** Where a note's words stand in this printing of the text; null when it is on the whole, or the words are not here. */
export function locate(note: Pick<Note, "from" | "to" | "quote">, words: string[]): Range | null {
  if (note.from === null || note.to === null) return null;
  const wanted = fold(note.quote);
  if (fold(quoteOf(words, { from: note.from, to: note.to })) === wanted) return { from: note.from, to: note.to };
  const need = wanted.split(" ");
  // words of this text as folded pieces, each knowing the word it comes from ("[" folds to nothing)
  const have = words.flatMap((w, at) => fold(w).split(" ").filter(Boolean).map((text) => ({ text, at })));
  // as they are, or else as another book spells them
  for (const same of [(a: string, b: string) => a === b, nearly]) {
    let best: Range | null = null;
    for (let i = 0; i + need.length <= have.length; i++) {
      if (!need.every((w, j) => same(have[i + j]!.text, w))) continue;
      const found = { from: have[i]!.at, to: have[i + need.length - 1]!.at };
      if (!best || Math.abs(found.from - note.from) < Math.abs(best.from - note.from)) best = found;
    }
    if (best) return best;
  }
  return null;
}

/** What a text is, to find it again among the noted ones. A hadith that recites a verse is both. */
export type Kind = "quran" | "hadith" | "saying";
/**
 * The library marks verses; the rest goes by the words. What names the Prophet ﷺ counts as hadith, and what is set in
 * the brackets of the Quran, or comes after "Allah says", as a verse. Everything else is a saying, or some other text.
 */
export function kindsOf(unit: Pick<StudyUnit, "verse" | "lines">): Kind[] {
  if (unit.verse) return ["quran"];
  const said = unit.lines.filter((l) => l.quiet).map((l) => fold(l.text)), own = unit.lines.filter((l) => !l.quiet).map((l) => l.text).join(" ").trim();
  if (said.some((l) => /قال (الله )?تعالي/.test(l)) || /^[﴿{][^﴾}]*[﴾}][\s.]*$/.test(own)) return ["quran"];
  const all = unit.lines.map((l) => l.text).join(" ");
  return [/صلي الله (?:تعالي )?عليه/.test(fold(all)) ? "hadith" : "saying", ...(/[﴿﴾{}]/.test(all) ? ["quran"] as const : [])];
}

export interface Marks { /** There is a note on the whole text */ whole: boolean; words: boolean[] }
/** Without those of other places that only mention this text: they mark no words. */
const onIt = (notes: Note[]) => (notes.some((n) => n.mentionedAt) ? notes.filter((n) => !n.mentionedAt) : notes);
export const mentionsIn = (notes: Note[]) => notes.filter((n) => n.mentionedAt);
export function marksOf(notes: Note[], words: string[]): Marks {
  const marks: Marks = { whole: false, words: words.map(() => false) };
  for (const n of onIt(notes)) {
    const at = locate(n, words);
    if (at) marks.words.fill(true, at.from, at.to + 1); else marks.whole = true;
  }
  return marks;
}

/** Where other notes begin or end than on the word before: two noted words side by side are not one phrase. */
export function breaksOf(notes: Note[], words: string[]): boolean[] {
  const places = onIt(notes).map((n) => locate(n, words)).filter((r) => r !== null);
  return words.map((_, i) => places.some((r) => r.from === i || r.to === i - 1));
}

/** The notes on exactly these words, or on the whole text. */
export const notesOnly = (notes: Note[], words: string[], range: Range | null): Note[] =>
  notes.filter((n) => { const at = locate(n, words); return at?.from === range?.from && at?.to === range?.to; });

/** The notes on a word, the closest first: one on the word itself before one on the sentence around it. */
export function notesAt(notes: Note[], words: string[], word: number): Note[] {
  return notes.map((note) => ({ note, at: locate(note, words) }))
    .filter((x): x is { note: Note; at: Range } => !!x.at && x.at.from <= word && word <= x.at.to)
    .sort((a, b) => (a.at.to - a.at.from) - (b.at.to - b.at.from) || b.note.createdAt - a.note.createdAt)
    .map((x) => x.note);
}

export interface NoteGroup { /** Empty when the notes are on the whole text */ quote: string; notes: Note[] }
/** Everything ever noted on one text, notes on the same words together: first the word that was tapped, then the whole text, then in reading order. */
export function historyOf(notes: Note[], words: string[], tapped: number | null): NoteGroup[] {
  const groups = new Map<string, NoteGroup & { rank: number }>();
  for (const note of onIt([...notes]).sort((a, b) => a.createdAt - b.createdAt)) {
    const at = locate(note, words);
    // words this printing does not have are still shown, under their own quote
    const key = at ? `${at.from}-${at.to}` : note.from === null ? "" : note.quote;
    const rank = at && tapped !== null && at.from <= tapped && tapped <= at.to ? at.to - at.from - 1e6
      : at ? at.from : note.from === null ? -1 : 1e6;
    const group = groups.get(key);
    if (group) group.notes.push(note);
    else groups.set(key, { quote: note.from === null ? "" : at ? quoteOf(words, at) : note.quote, notes: [note], rank });
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank).map(({ quote, notes }) => ({ quote, notes }));
}

/** One row of the reader. */
export interface Row {
  key: string; section: StudySection;
  /** Null for the row of the title, whose words can be noted like any others. */
  unit: StudyUnit | null; words: string[]; lang: string;
  title: ReturnType<typeof titleOf>;
  /** 0 for a section, 1 for one inside it, and so on: books skip levels, so the printed level does not say. */
  depth: number;
  /** Printed on the book's cover */
  cover: boolean;
}
export function rowsOf(book: StudyBook): Row[] {
  const depths = depthsOf(book.sections);
  return book.sections.flatMap((section, nth): Row[] => {
    const title = sectionTitle(book, section), shared = { section, title, depth: depths[nth]! };
    return [
      { ...shared, key: section.key, unit: null, words: wordsOfLine(title.script?.text ?? title.roman), lang: title.script?.lang ?? "en", cover: false },
      // a text can stand twice in one section
      ...section.units.map((unit, i) => ({ ...shared, key: `${section.key}/${i}`, unit, words: wordsOf(unit), lang: unit.lang, cover: isUntitled(section) && unit.page === 1 })),
    ];
  });
}
/** The first pages of a book, before its first title. */
export const isUntitled = ({ title }: Pick<StudySection, "title">) => !title.ur && !title.ar && !title.roman;
/** The rows to show. A title printed twice is shown once, unless there are notes on the second; the first pages have none to show. */
export function shownRows(book: StudyBook, noted: Set<string>): Row[] {
  return rowsOf(book).filter((r) => {
    if (!r.unit && isUntitled(r.section)) return noted.has(r.section.key) || r.section.lostPages.length > 0;
    const sub = r.unit && subtitleOf(r.section);
    return !sub || sub.key !== r.unit!.key || noted.has(sub.key);
  });
}
/** Where studying stops: the rows with notes, in the order of the book. A text that stands twice counts once: where a note on it was taken, or else where it stands first. */
export function stopsOf(rows: Row[], on: Map<string, Note[]>, bookId: number): number[] {
  const stops = new Map<string, { at: number; own: boolean }>();
  rows.forEach((r, at) => {
    const t = targetOf(r), notes = on.get(t), before = stops.get(t);
    if (!notes || before?.own) return;
    const own = notes.some((n) => !isReference(n, bookId, r.section.key));
    if (!before || own) stops.set(t, { at, own });
  });
  return [...stops.values()].map((s) => s.at).sort((a, b) => a - b);
}
/** What a text says, without the words that introduce it. */
export function ownText(unit: Pick<StudyUnit, "lines">): string {
  const own = unit.lines.filter((l) => !l.quiet);
  return (own.length ? own : unit.lines).map((l) => l.text).join(" ");
}
/** How many sections each one stands in. */
export function depthsOf(sections: Pick<StudySection, "level">[]): number[] {
  const around: number[] = [];
  return sections.map(({ level }) => {
    while (around.length && around.at(-1)! >= level) around.pop();
    return around.push(level) - 1;
  });
}
/** Some books print the Roman title as the first line under the title: that line, when it is only that. */
export function subtitleOf(section: StudySection): { key: string; text: string } | null {
  const [unit] = section.units, line = unit?.lines[0]?.text, { no, roman } = titleOf(section.title);
  if (!unit || !line || !no || roman || unit.lang !== "en" || unit.lines.length > 1 || line.length > 80) return null;
  const found = titleOf({ ur: null, ar: null, roman: line });
  return found.no === no && found.roman ? { key: unit.key, text: found.roman } : null;
}
export const targetOf = (row: Row) => row.unit?.key ?? row.section.key;

export function byTarget(notes: Note[]): Map<string, Note[]> {
  const map = new Map<string, Note[]>();
  for (const n of notes) map.get(n.target)?.push(n) ?? map.set(n.target, [n]);
  return map;
}
