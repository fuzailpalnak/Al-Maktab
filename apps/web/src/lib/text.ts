/** Working with the books' text. Nothing here touches the page, so the tests run it directly. */
import type { Block, SearchHit, Title, TocEntry } from "@almaktab/contracts";

export interface Span { start: number; end: number }

/** Without harakat. Offsets no longer fit afterwards: cut the text first. */
export const withoutHarakat = (text: string) => text.replace(/[\u064B-\u0652\u0670]/g, "");

export const withoutBullet = (text: string) => text.replace(/^[•●▪◦*\p{So}\s]+(?=\S)/u, "");

export interface Shown { text: string; lang: "ur" | "ar" | "ur-Latn" }
/** The title in Urdu or Arabic letters, and the one in Roman letters; the file's name if a book has neither. */
export function titles(title: Title, name = ""): { script: Shown | null; roman: string | null } {
  const script: Shown | null = title.ur ? { text: withoutBullet(title.ur), lang: "ur" }
    : title.ar ? { text: withoutBullet(title.ar), lang: "ar" } : null;
  if (script || title.roman || !name) return { script, roman: title.roman };
  return /\p{Script=Arabic}/u.test(name) ? { script: { text: name, lang: "ur" }, roman: null } : { script: null, roman: name };
}
export function plainTitle(title: Title, name = ""): string {
  const { script, roman } = titles(title, name);
  return roman ?? script?.text ?? "";
}

/** Letters as a title is looked for: without case, harakat, accents and apostrophes; ی ي ى, ک ك, ہ ه ة and the alifs alike. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[يىے]/g, "ی").replace(/ك/g, "ک").replace(/[ةهۃھ]/g, "ہ").replace(/ٱ/g, "ا").replace(/['’‘ʼ`]/g, "");
/** Whether a title, in any of its scripts, has every word that was typed. */
export function titleMatches(title: Title, name: string, typed: string): boolean {
  const all = plain([title.ur, title.ar, title.roman, name].filter(Boolean).join(" "));
  return plain(typed).split(/[\s-]+/).every((word) => all.includes(word));
}

/** A search for exactly these words, as the API takes it, and back. */
export const asPhrase = (words: string) => `"${words.replace(/["“”«»]/g, " ").trim()}"`;
export const phraseIn = (q: string) => /^"([^"]+)"$/.exec(q)?.[1] ?? null;

/** A line that only introduces what follows, or only says where it is from. */
export const isQuiet = (text: string) => text.length < 60 && (/:\s*$/.test(text) || /^\s*[[(]/.test(text));

export type Piece =
  | { kind: "text" | "reference"; text: string }
  | { kind: "marker"; text: string; footnoteId: number | null };

/** A reference together with the square brackets it is printed in: [القواعد (ص: 13)]. */
function bracketed(text: string, r: Span): Span {
  const open = text.lastIndexOf("[", r.start), close = text.indexOf("]", r.end - 1);
  const inside = open >= 0 && close >= 0 && close - open < 120 && !text.slice(open, r.start).includes("]") && !text.slice(r.end, close).includes("[");
  return inside ? { start: open, end: close + 1 } : { start: r.start, end: r.end };
}

/** A block's text, cut at its footnote markers and printed references. */
export function pieces(block: Pick<Block, "text" | "footnoteRefs" | "quranRefs">): Piece[] {
  const marks = [
    ...block.footnoteRefs.map((r) => ({ ...r, marker: true as const })),
    ...block.quranRefs.map((r) => ({ ...bracketed(block.text, r), marker: false as const })),
  ].sort((a, b) => a.start - b.start);
  const out: Piece[] = [];
  let at = 0;
  const text = (to: number) => { if (to > at) out.push({ kind: "text", text: block.text.slice(at, to) }); };
  for (const m of marks) {
    if (m.start < at) continue; // overlaps the last one
    text(m.start);
    if (m.marker) out.push({ kind: "marker", text: m.label, footnoteId: m.footnoteId });
    else out.push({ kind: "reference", text: block.text.slice(m.start, m.end) });
    at = m.end;
  }
  text(block.text.length);
  return out;
}

/** A passage without the references printed after it, and those references. */
export function splitReferences(hit: Pick<SearchHit, "text" | "references">): { body: string; references: string[] } {
  let end = hit.text.length;
  for (const r of [...hit.references].sort((a, b) => b.start - a.start)) {
    if (/[\p{L}\p{N}]/u.test(hit.text.slice(r.end, end))) break;
    end = r.start;
  }
  const seen = new Set(hit.references.map((r) => r.raw.replace(/\s+/g, " ").replace(/^\[([^[\]]*)\]$/, "$1").trim()));
  const body = hit.text.slice(0, end).trimEnd();
  return body ? { body, references: [...seen] } : { body: hit.text, references: [...seen] };
}

export interface Excerpt { pieces: { text: string; hit: boolean }[]; cutBefore: boolean; cutAfter: boolean }
/** The text with its matches marked; a long one is cut to about `limit` letters around the first match. */
export function excerpt(text: string, highlights: Span[], limit: number): Excerpt {
  let from = 0, to = text.length;
  if (text.length > limit * 1.25) {
    const first = highlights[0]?.start ?? 0;
    if (first > limit / 2) from = text.lastIndexOf(" ", first - Math.round(limit / 3)) + 1;
    const last = Math.max(from + limit, highlights[0]?.end ?? 0);
    if (last < text.length) { const space = text.indexOf(" ", last); to = space < 0 ? text.length : space; }
  }
  const out: Excerpt = { pieces: [], cutBefore: from > 0, cutAfter: to < text.length };
  const push = (a: number, b: number, hit: boolean) => {
    if (b > a) out.pieces.push({ text: text.slice(a, b).replace(/\s*\n\s*/g, " "), hit });
  };
  let at = from;
  for (const h of highlights) {
    if (h.start < at) continue;
    if (h.end > to) break;
    push(at, h.start, false); push(h.start, h.end, true); at = h.end;
  }
  push(at, to, false);
  return out;
}

export interface Chapter { entry: TocEntry; sections: { entry: TocEntry; depth: number }[] }
/** Top-level entries, each with everything below it in reading order. */
export function chapters(toc: TocEntry[]): Chapter[] {
  const out: Chapter[] = [];
  const depths = new Map<number, number>();
  for (const entry of toc) {
    const parent = entry.parentId === null ? undefined : depths.get(entry.parentId);
    depths.set(entry.id, parent === undefined ? 0 : parent + 1);
    if (parent === undefined || !out.length) out.push({ entry, sections: [] });
    else out.at(-1)!.sections.push({ entry, depth: parent + 1 });
  }
  return out;
}

/** The section being read on `page`: the last to begin on or before it. */
export const sectionAt = (toc: TocEntry[], page: number) => toc.findLast((t) => t.page <= page) ?? null;

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** How deep a heading stands in the book: 1 for a title, 2 under it, 3 under that and below. */
export function levelOf(toc: TocEntry[], id: number): 1 | 2 | 3 {
  const up = (of: number) => toc.find((e) => e.id === of)?.parentId ?? null;
  const parent = up(id);
  return parent === null ? 1 : up(parent) === null ? 2 : 3;
}
