import { fold, foldedWords } from "../../lib/fold.ts";

/**
 * What the reader typed, understood:
 *   انما الاعمال      every word, in any order; each also with prefixes attached (والاعمال)
 *   "انما الاعمال"    exactly these words, in this order
 *   -الصلاة           without this word
 */
export interface Term {
  /** Consecutive words; for each, the forms that match it. */
  words: string[][];
  negated: boolean;
}
export interface ParsedQuery {
  terms: Term[];
  /** tsquery that finds a passage. */
  matching: string;
  /** tsquery with the words only as typed: these passages come first. */
  exact: string;
}

const MAX_WORDS = 16;
const CONJUNCTIONS = ["", "و", "ف"];

/** The folded word itself, then the forms it takes with و ف ب ل ك and the article written onto it. */
export function withPrefixes(word: string): string[] {
  if (!/^\p{Script=Arabic}{2,}$/u.test(word)) return [word];
  const definite = word.startsWith("ال") && word.length >= 4;
  const stem = definite ? word.slice(2) : word;
  // ل takes the article's place (للناس), and three lams are never written: لله, للغه
  const particles = ["ال", "بال", "كال", stem.startsWith("ل") ? "ل" : "لل"];
  // On a two-letter word a single letter mostly makes another word: رب -> كرب
  if (!definite) particles.unshift("", ...(stem.length > 2 ? ["ب", "ك", "ل"] : []));
  return [...new Set([word, ...CONJUNCTIONS.flatMap((c) => particles.map((p) => c + p + stem))])];
}

/** null when nothing searchable was typed. */
export function parseQuery(input: string): ParsedQuery | null {
  const terms: Term[] = [];
  let count = 0;
  for (const m of input.matchAll(/(?<![^\s"“”«»])(-?)(?:["“”«]([^"“”»]*)["“”»]?|([^\s"“”«»]+))|([^\s"“”«»]+)/gu)) {
    const words = fold(m[2] ?? m[3] ?? m[4] ?? "").split(" ").filter(Boolean).slice(0, MAX_WORDS - count);
    if (words.length === 0) continue;
    count += words.length;
    const negated = m[1] === "-";
    if (m[2] !== undefined) terms.push({ words: words.map((w) => [w]), negated });
    else for (const w of words) terms.push({ words: [negated ? [w] : withPrefixes(w)], negated });
  }
  if (!terms.some((t) => !t.negated)) return null;
  return { terms, matching: toTsquery(terms, (forms) => forms), exact: toTsquery(terms, (forms) => forms.slice(0, 1)) };
}

/** Folded words hold only letters and digits, so quoting them is safe. `A` is the text itself (D: its references). */
function toTsquery(terms: Term[], pick: (forms: string[]) => string[]): string {
  return terms.map((t) => {
    const words = t.words.map((forms) => `(${pick(forms).map((w) => `'${w}':A`).join(" | ")})`);
    return `${t.negated ? "!" : ""}(${words.join(" <-> ")})`;
  }).join(" & ");
}

export interface Span { start: number; end: number }

/**
 * Where the terms stand in a passage. Where all of them stand together as typed, only that is marked:
 * whoever searches عن أسامة رضي الله عنه is not looking for every other الله.
 * References are not searched, so nothing in them is marked.
 */
export function findHighlights(text: string, terms: Term[], references: Span[]): Span[] {
  const words = foldedWords(text).filter((w) => !references.some((r) => w.start >= r.start && w.end <= r.end));
  const find = (wanted: string[][]): Span[] => {
    const forms = wanted.map((f) => new Set(f));
    const found: Span[] = [];
    for (let i = 0; i + forms.length <= words.length; i++) {
      if (forms.every((f, k) => f.has(words[i + k]!.text))) {
        found.push({ start: words[i]!.start, end: words[i + forms.length - 1]!.end });
      }
    }
    return found;
  };
  const wanted = terms.filter((t) => !t.negated).map((t) => t.words);
  const together = wanted.length > 1 ? find(wanted.flat()) : [];
  const spans = together.length ? together : wanted.flatMap(find);
  spans.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged.at(-1);
    if (last && s.start < last.end) last.end = Math.max(last.end, s.end);
    else merged.push({ ...s });
  }
  return merged;
}
