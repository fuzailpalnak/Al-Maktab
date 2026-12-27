/** What a note hangs on, and which notes belong where. No screens and no database here, so the tests run it directly. */
import type { StudyBook, StudySection, StudyUnit } from "@almaktab/contracts";
import { fold } from "@almaktab/reading";

/** All the notes on one book taken with one professor. */
export interface Notebook { id: string; bookId: number; professor: string; startedAt: number }

export interface Note {
  id: string;
  notebookId: string;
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
  professor: string;
  startedAt: number;
}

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
  let best: Range | null = null;
  for (let i = 0; i + need.length <= have.length; i++) {
    if (!need.every((w, j) => have[i + j]!.text === w)) continue;
    const found = { from: have[i]!.at, to: have[i + need.length - 1]!.at };
    if (!best || Math.abs(found.from - note.from) < Math.abs(best.from - note.from)) best = found;
  }
  return best;
}

export interface Marks { /** There is a note on the whole text */ whole: boolean; words: boolean[] }
export function marksOf(notes: Note[], words: string[]): Marks {
  const marks: Marks = { whole: false, words: words.map(() => false) };
  for (const n of notes) {
    const at = locate(n, words);
    if (at) marks.words.fill(true, at.from, at.to + 1); else marks.whole = true;
  }
  return marks;
}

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
  for (const note of [...notes].sort((a, b) => a.createdAt - b.createdAt)) {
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
export type Row = { key: string; section: StudySection; unit: StudyUnit | null; words: string[] };
export const rowsOf = (book: StudyBook): Row[] => book.sections.flatMap((section) => [
  { key: section.key, section, unit: null, words: [] },
  // a text can stand twice in one section
  ...section.units.map((unit, i) => ({ key: `${section.key}/${i}`, section, unit, words: wordsOf(unit) })),
]);
export const targetOf = (row: Row) => row.unit?.key ?? row.section.key;

export function byTarget(notes: Note[]): Map<string, Note[]> {
  const map = new Map<string, Note[]>();
  for (const n of notes) map.get(n.target)?.push(n) ?? map.set(n.target, [n]);
  return map;
}
