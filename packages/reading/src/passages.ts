/**
 * The books print a passage up to three times in a row: Arabic, Urdu, Roman. These rules put the
 * copies together again and lay a topic out in parts. Nothing but printed page numbers is dropped: with
 * both translations switched on, every other block and every footnote is shown.
 */
import type { Block, Footnote, Topic } from "@almaktab/contracts";
import { isQuiet, withoutHarakat } from "./text.ts";

export interface Shown { ur: boolean; en: boolean }
export type Unit = { blocks: Block[] };

const ORDER: Record<string, number> = { ar: 0, ur: 1, en: 2 };
const has = (blocks: Block[], lang: string) => blocks.some((b) => b.lang === lang);

/** Blocks as passages. A new passage begins where the languages start over. */
export function passages(blocks: Block[]): Unit[] {
  const out: Unit[] = [];
  let reached = -1;
  for (const block of blocks) {
    const order = ORDER[block.lang];
    if (!out.length || (order !== undefined && order < reached)) {
      out.push({ blocks: [block] });
      reached = order ?? -1;
    } else {
      out.at(-1)!.blocks.push(block);
      reached = order ?? reached;
    }
  }
  return out.flatMap(apart);
}

/** A run in one language has no copies to keep together: each paragraph is a passage, with the line that introduces it. */
function apart(unit: Unit): Unit[] {
  if (new Set(unit.blocks.map((b) => b.lang)).size > 1) return [unit];
  const out: Unit[] = [];
  let introduced = false;
  for (const { blocks } of paragraphs(unit.blocks)) {
    if (introduced) out.at(-1)!.blocks.push(...blocks);
    else out.push({ blocks });
    introduced = /:\s*$/.test(blocks.at(-1)!.text);
  }
  return out;
}

export interface Layer { lang: "ar" | "ur" | "en"; blocks: Block[]; /** Stands under the Arabic it translates */ translation: boolean }
/**
 * What to show of a passage. Always the Arabic; a passage without Arabic is the book's own words and
 * is shown in Urdu, or in Roman if only that is wanted or printed. Under the Arabic, a chosen
 * translation that is missing gives way to the other one.
 */
export function layers({ blocks }: Unit, chosen: Shown): Layer[] {
  const of = (lang: "ur" | "en") => blocks.filter((b) => b.lang === lang);
  const arabic = blocks.filter((b) => b.lang !== "ur" && b.lang !== "en");
  const original = has(arabic, "ar") || has(arabic, "mixed"); // more than an ornament
  const there = (["ur", "en"] as const).filter((l) => has(blocks, l));
  let shown = there.filter((l) => chosen[l]);
  if (!shown.length && (!original || chosen.ur || chosen.en)) shown = there.slice(0, 1);
  return [
    ...(arabic.length ? [{ lang: "ar" as const, blocks: arabic, translation: false }] : []),
    ...shown.map((lang, i) => ({ lang, blocks: of(lang), translation: original || i > 0 })),
  ];
}

export type Item = { page: number; lost?: undefined; unit: Unit } | { page: number; lost: true };
export interface Laid {
  /** The topic's own title as printed, with its copy in Roman letters. */
  title: Block | null;
  roman: Block | null;
  /** Sections that are only a title and lead into this topic. */
  leading: number[];
  parts: Item[][];
  /** The footnotes that belong to a block, by the block's id. Every footnote stands in one place. */
  notes: Map<number, Footnote[]>;
}

/** About this many letters of a passage's first language make one part: some two screens. */
const PART = 1000;

/** The number printed at the foot of a page, stored as a line of text. The top of a topic says which pages it is on. */
export const isPageNumber = (b: Block) => b.kind === "paragraph" && b.lang === "und" && /^\s*\d+\s*$/.test(b.text);

export function layOut(topic: Pick<Topic, "id" | "blocks" | "footnotes" | "lostPages">): Laid {
  const blocks = topic.blocks.filter((b) => !isPageNumber(b));
  let from = 0;
  const heads: { title: Block; roman: Block | null }[] = [];
  while (blocks[from]?.kind === "heading") {
    const title = blocks[from++]!, next = blocks[from];
    const roman = title.lang !== "en" && next?.lang === "en" && next.text.length <= 120 ? next : null;
    if (roman) from++;
    heads.push({ title, roman });
  }
  const own = heads.at(-1)?.title.sectionId === topic.id ? heads.pop()! : null;

  const items: Item[] = [
    ...passages(blocks.slice(from)).map((unit) => ({ page: unit.blocks[0]!.page, unit })),
    ...topic.lostPages.map((page) => ({ page, lost: true as const })),
  ].sort((a, b) => a.page - b.page);

  // a footnote stands with the block that has its marker, else with the last one before it
  const owner = new Map<number, number>();
  for (const b of blocks) for (const r of b.footnoteRefs) if (r.footnoteId !== null && !owner.has(r.footnoteId)) owner.set(r.footnoteId, b.id);
  const notes = new Map<number, Footnote[]>();
  for (const n of topic.footnotes) {
    const block = owner.get(n.id) ?? (blocks.findLast((b) => b.id < n.id) ?? blocks[0])?.id;
    if (block !== undefined) notes.set(block, [...notes.get(block) ?? [], n]);
  }
  return {
    title: own?.title ?? null, roman: own?.roman ?? null,
    leading: heads.map((h) => h.title.sectionId), parts: divide(items), notes,
  };
}

function weight(item: Item): number {
  if (item.lost) return PART;
  const { blocks } = item.unit;
  const lang = ["ar", "ur", "en"].find((l) => has(blocks, l));
  return blocks.reduce((sum, b) => sum + (b.lang === lang || !lang ? withoutHarakat(b.text).length : 0), 0);
}

/** Even parts, cut only between passages. The same whatever translation is shown, so that links keep. */
function divide(items: Item[]): Item[][] {
  const total = items.reduce((sum, i) => sum + weight(i), 0);
  const count = Math.max(1, Math.round(total / PART)), size = total / count || 1;
  const parts: Item[][] = Array.from({ length: count }, () => []);
  let before = 0;
  for (const item of items) {
    const w = weight(item);
    parts[Math.min(count - 1, Math.floor((before + w / 2) / size))]!.push(item);
    before += w;
  }
  const filled = parts.filter((p) => p.length);
  return filled.length ? filled : [[]];
}

/** The part a block or footnote is read in. */
export function partOf(laid: Laid, id: number): number {
  const block = [...laid.notes].find(([, notes]) => notes.some((n) => n.id === id))?.[0] ?? id;
  return Math.max(0, laid.parts.findIndex((p) => p.some((i) => !i.lost && i.unit.blocks.some((b) => b.id === block))));
}
export const partOfPage = (laid: Laid, page: number) =>
  Math.max(0, laid.parts.findIndex((p) => p.some((i) => i.page === page || (!i.lost && i.unit.blocks.some((b) => b.page <= page && page <= b.pageEnd)))));

const SIGLA = "حم|طب|حب|هق|مي|بزار|خ|م|د|ن|ت|ه|ك";
const REFERENCE = new RegExp(String.raw`\s*((?:\((?:${SIGLA})(?=[\s)،])[^()[\]]*\)[^[\]()]*)?\[[^[\]]*\](?:\s*\([^()]*\))?)\s*\.?\s*$`, "u");

/** Where the references printed after a block's text begin; the text's length if there are none. */
export function referencesFrom(block: Pick<Block, "text" | "footnoteRefs">): number {
  let end = block.text.length;
  const marker = Math.max(0, ...block.footnoteRefs.map((r) => r.end));
  for (let m; (m = REFERENCE.exec(block.text.slice(0, end))) && m.index >= marker;) end = m.index;
  return end;
}

export interface Paragraph { blocks: Block[]; }
/**
 * Text is often stored line by line. A reference runs on after the text it belongs to, and so do
 * the lines of one Arabic sentence; other blocks stand on their own.
 */
export function paragraphs(blocks: Block[]): Paragraph[] {
  const out: Paragraph[] = [];
  for (const block of blocks) {
    const last = out.at(-1)?.blocks.at(-1);
    const runsOn = last && last.lang === block.lang && last.kind === "paragraph" && block.kind === "paragraph"
      && (referencesFrom(block) === 0
        ? !/:\s*$/.test(last.text)
        : block.lang === "ar" && /[\p{L}\p{M}،]\s*$/u.test(last.text) && !/^\s*[\d٠-٩۰-۹•❄-]/u.test(block.text));
    if (runsOn) out.at(-1)!.blocks.push(block);
    else out.push({ blocks: [block] });
  }
  return out;
}

/** A short line that only introduces the text after it, or only says where it is from. */
export const quiet = (p: Paragraph) => p.blocks.length === 1 && isQuiet(p.blocks[0]!.text);
/** قال تعالى: and the like. It belongs to what follows. */
export const introduces = (p: Paragraph) => quiet(p) && /:\s*$/.test(p.blocks[0]!.text);

const HIS_WORDS = /تعالى|عز وجل|سبحانه|قال الله/;
/**
 * A paragraph that is a Quran verse and nothing else, apart from its reference. Some are printed without
 * ﴿ ﴾: those are told by the line `before` them, قال تعالى:, together with a reference to the Quran at the end.
 */
export function isVerse({ blocks }: Paragraph, before?: Paragraph): boolean {
  if (before && blocks.every((b) => b.lang === "ar") && introduces(before) && HIS_WORDS.test(withoutHarakat(before.blocks[0]!.text))) {
    const last = blocks.at(-1)!, from = referencesFrom(last);
    if (last.quranRefs.some((r) => r.start >= from)) return true;
  }
  const own = blocks.filter((b) => referencesFrom(b) > 0);
  return own.length > 0 && own.every((b) => {
    const words = b.text.slice(0, referencesFrom(b)).replace(/[\s.۔،]/g, "").length;
    const quoted = b.quranSpans.reduce((sum, s) => sum + b.text.slice(s.start, s.end).replace(/[\s.۔،]/g, "").length, 0);
    return quoted > 0 && quoted >= words * 0.95;
  });
}

/** Text with its bracketed references apart: [خ: الصلاة: 373 - م: 556]. */
export const withReferences = (text: string) =>
  text.split(/(\[[^[\]]{0,200}[\d٠-٩۰-۹][^[\]]{0,200}\])/).map((s, i) => ({ text: s, reference: i % 2 === 1 })).filter((s) => s.text);

/** A printed word as search takes it: letters only. null for signs, digits and single letters. */
export function searchable(word: string): string | null {
  const letters = word.replace(/[^\u0621-\u063A\u0641-\u064A\u0671]/g, "");
  return letters.length > 1 ? letters : null;
}
