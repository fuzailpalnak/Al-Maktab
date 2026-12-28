import { createHash } from "node:crypto";
import type { Block, Footnote, StudyLine, StudySection, StudyUnit } from "@almaktab/contracts";
import { fold, isPageNumber, isQuiet, paragraphs, passages, referencesFrom, withoutBullet } from "@almaktab/reading";
import { toBlock, toFootnote, toTitle } from "./mapper.ts";
import type { BlockRow, SectionRow } from "./repository.ts";

/** An Arabic passage of the book, and the text it is a copy of. */
export interface PassageRow {
  block_ordinals: number[];
  text_id: number;
  surah: number | null;
  ayah_from: number | null;
  ayah_to: number | null;
  books: number[];
}

const hash = (text: string) => createHash("sha1").update(text).digest("hex").slice(0, 12);

const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/ (?=[.،؛:؟»﴾)])/g, "").trim();
const countWords = (text: string) => text.split(" ").filter(Boolean).length;

interface Split { text: string; reference: string; /** Footnotes by the number of words before their markers */ marks: { id: number; after: number }[] }
/** A block's own words: footnote markers cut out, and the reference printed after them apart. */
function split(block: Block): Split {
  const end = referencesFrom(block);
  // letters taken for a marker stay: only a number can be one
  const markers = block.footnoteRefs.filter((r) => r.start < end && /[\d٠-٩۰-۹]/.test(block.text.slice(r.start, r.end)));
  const cut = (upTo: number) => {
    let kept = block.text.slice(0, upTo);
    for (const r of markers.filter((m) => m.start < upTo).toSorted((a, b) => b.start - a.start)) kept = kept.slice(0, r.start) + kept.slice(Math.min(r.end, upTo));
    return kept;
  };
  let text = cut(end);
  const bullet = block.kind === "list_item" ? 0 : countWords(tidy(text)) - countWords(tidy(withoutBullet(text)));
  if (block.kind !== "list_item") text = withoutBullet(text);
  const marks = block.footnoteRefs.flatMap((r) => (r.footnoteId === null ? [] : [{ id: r.footnoteId, after: Math.max(0, countWords(tidy(cut(r.end))) - bullet) }]));
  return { text: tidy(text), reference: block.text.slice(end).trim(), marks };
}

function compose(blocks: Block[]): { lines: StudyLine[]; reference: string | null; /** Footnote id to the word its marker stands after */ marked: Map<number, number> } {
  const lines: StudyLine[] = [], references: string[] = [], marked = new Map<number, number>();
  let before = 0;
  for (const p of paragraphs(blocks)) {
    const parts = p.blocks.map(split);
    for (const { text, marks } of parts) {
      for (const m of marks) if (!marked.has(m.id)) marked.set(m.id, Math.max(0, before + m.after - 1));
      before += countWords(text);
    }
    const text = parts.map((x) => x.text).filter(Boolean).join(" ");
    if (text) lines.push({ text, quiet: isQuiet(text) });
    references.push(...parts.map((x) => x.reference).filter(Boolean));
  }
  return { lines, reference: references.join(" ") || null, marked };
}

const plain = (blocks: Block[]) => {
  const { lines, reference } = compose(blocks);
  return [...lines.map((l) => l.text), reference].filter(Boolean).join("\n");
};

/** The book as sections of units, each unit under a key that outlives the next extraction. */
export function toStudy(bookId: number, lastPage: number, rows: BlockRow[], sections: SectionRow[], found: PassageRow[], lost: number[]): StudySection[] {
  const passageOf = new Map(found.flatMap((p) => p.block_ordinals.map((o) => [o, p] as const)));
  const notes = new Map<number, Footnote>(rows.filter((r) => r.kind === "footnote").map((r) => [r.ordinal, toFootnote(r)]));
  const bySection = Map.groupBy(rows.filter((r) => r.kind !== "footnote").map(toBlock).filter((b) => !isPageNumber(b)), (b) => b.sectionId);
  const seen = new Map<string, number>();

  /** `before`: the unit above, which takes in a reference standing alone, and what is left of its translation. */
  const unit = (main: Block[], others: Block[][], passage: PassageRow | null, before?: StudyUnit): StudyUnit | null => {
    const { lines, reference, marked } = compose(main);
    if (!lines.length) {
      const rest = others.filter((o) => o.length);
      if (!before) return rest.length ? unit(rest[0]!, rest.slice(1), null) : reference ? unit(main.map((b) => ({ ...b, text: `${b.text} .` })), [], null) : null;
      if (reference) before.reference = [before.reference, reference].filter(Boolean).join(" ");
      for (const o of rest) {
        const same = before.translations.find((t) => t.lang === o[0]!.lang);
        if (same) same.text += `\n${plain(o)}`; else before.translations.push({ lang: o[0]!.lang, text: plain(o) });
      }
      return null;
    }
    const ids = [...main, ...others.flat()].flatMap((b) => b.footnoteRefs.map((r) => r.footnoteId));
    return {
      key: passage ? `t:${passage.text_id}` : `p:${bookId}:${hash(fold(lines.map((l) => l.text).join(" ")))}`,
      lang: main[0]!.lang === "ur" || main[0]!.lang === "en" ? main[0]!.lang : "ar",
      verse: passage?.surah ? { surah: passage.surah, ayahFrom: passage.ayah_from!, ayahTo: passage.ayah_to! } : null,
      page: main[0]!.page, lines, reference,
      translations: others.filter((o) => o.length).map((o) => ({ lang: o[0]!.lang, text: plain(o) })),
      footnotes: [...new Set(ids)].flatMap((id) => {
        const n = id === null ? undefined : notes.get(id);
        return n ? [{ label: n.label, lang: n.lang, text: n.text, word: marked.get(n.id) ?? null }] : [];
      }),
      books: passage?.books.filter((b) => b !== bookId) ?? [],
    };
  };

  const units = (blocks: Block[]): StudyUnit[] => {
    const out: StudyUnit[] = [];
    const add = (main: Block[], others: Block[][], passage: PassageRow | null) => {
      const made = unit(main, others, passage, out.at(-1));
      if (made) out.push(made);
    };
    for (const { blocks: all } of passages(blocks)) {
      const ur = all.filter((b) => b.lang === "ur"), en = all.filter((b) => b.lang === "en");
      const arabic = all.filter((b) => b.lang !== "ur" && b.lang !== "en");
      if (!arabic.some((b) => b.lang === "ar" || b.lang === "mixed")) {
        if (ur.length) add(ur, [en], null);
        else if (en.length) add(en, [], null);
        continue;
      }
      // a run of Arabic can hold several texts; the translation after it belongs to the last
      const runs: { passage: PassageRow | null; blocks: Block[] }[] = [];
      for (const b of arabic) {
        const passage = passageOf.get(b.id) ?? null, last = runs.at(-1);
        if (last && (last.passage === passage || !passage)) last.blocks.push(b);
        else if (last && !last.passage) { last.blocks.push(b); last.passage = passage; }
        else runs.push({ passage, blocks: [b] });
      }
      runs.forEach((r, i) => add(r.blocks, i === runs.length - 1 ? [ur, en] : [], r.passage));
    }
    return out;
  };

  const all: (SectionRow | null)[] = [null, ...sections];
  return all.flatMap((s, i) => {
    let blocks = bySection.get(s?.ordinal ?? 0) ?? [];
    if (blocks[0]?.kind === "heading") blocks = blocks.slice(1);
    if (s?.title_roman && blocks[0]?.text === s.title_roman) blocks = blocks.slice(1);
    const from = s?.page ?? 1, to = all[i + 1]?.page ?? lastPage + 1;
    const lostPages = lost.filter((p) => p >= from && p < to);
    const own = units(blocks);
    if (!s && !own.length && !lostPages.length) return [];
    // titles repeat ("Conclusion"): the second one is ~2
    const name = s ? hash(fold(s.title_ur ?? s.title_ar ?? s.title_roman ?? "")) : "start";
    const nth = (seen.get(name) ?? 0) + 1;
    seen.set(name, nth);
    return [{
      key: `s:${bookId}:${name}${nth > 1 ? `~${nth}` : ""}`, level: s?.level ?? 1,
      title: s ? toTitle(s) : { ur: null, ar: null, roman: null }, page: from, units: own, lostPages,
    }];
  });
}
