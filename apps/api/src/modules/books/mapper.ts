import type { Block, Book, Footnote, Page, SectionRef, Title, TocEntry } from "@almaktab/contracts";
import { utf16Offsets } from "../../lib/offsets.ts";
import type { BlockRow, BookRow, SectionRow } from "./repository.ts";

type Titles = Pick<SectionRow, "title_ur" | "title_ar" | "title_roman">;
export const toTitle = (row: Titles): Title => ({ ur: row.title_ur, ar: row.title_ar, roman: row.title_roman });

/** `pdfs`: whether this server has the originals. */
export function toBook(row: BookRow, pdfs: boolean): Book {
  return {
    id: row.id, title: toTitle(row), name: row.name, author: row.author, kind: row.kind,
    pageCount: row.page_count, edition: row.document_id, hasPdf: pdfs && row.source === "local",
  };
}

export function toToc(rows: SectionRow[]): TocEntry[] {
  return rows.map((s) => ({
    id: s.ordinal, parentId: s.parent_ordinal || null, // 0 is the book itself
    level: s.level, page: s.page, title: toTitle(s),
  }));
}

function textFields(row: BlockRow) {
  const at = utf16Offsets(row.text);
  const fields: Omit<Footnote, "label"> = {
    id: row.ordinal, lang: row.lang, dir: row.direction, text: row.text, page: row.page_start, pageEnd: row.page_end,
    footnoteRefs: [], quranSpans: [], quranRefs: [],
  };
  for (const { kind, start, end, data } of row.annotations) {
    const span = { start: at(start), end: at(end) };
    if (kind === "footnote_ref") {
      fields.footnoteRefs.push({ ...span, label: data.label ?? "", footnoteId: data.block ?? null });
    } else if (kind === "quran") {
      fields.quranSpans.push(span);
    } else if (kind === "quran_ref") {
      fields.quranRefs.push({ ...span, surah: data.surah!, ayahFrom: data.ayah_from!, ayahTo: data.ayah_to! });
    }
  }
  return fields;
}

export function toFootnote(row: BlockRow): Footnote {
  return { ...textFields(row), label: row.label };
}

export function toBlock(row: BlockRow): Block {
  return {
    ...textFields(row), kind: row.kind, level: row.level, sectionId: row.section_ordinal,
    ...(row.table_pos && { table: row.table_pos }),
  };
}

/** Lay blocks out on pages from..to: every page appears, also one without text. */
export function toPages(from: number, to: number, blocks: BlockRow[], sections: SectionRow[], lost: number[]): Page[] {
  const refs = new Map<number, SectionRef>(sections.map((s) => [s.ordinal, { id: s.ordinal, title: toTitle(s) }]));
  const lostPages = new Set(lost);
  const pages: Page[] = [];
  for (let page = from; page <= to; page++) {
    pages.push({ page, section: null, textLost: lostPages.has(page), blocks: [], footnotes: [] });
  }
  for (const row of blocks) {
    const page = pages[row.page_start - from]!;
    if (row.kind === "footnote") {
      page.footnotes.push(toFootnote(row));
    } else {
      if (page.blocks.length === 0) page.section = refs.get(row.section_ordinal) ?? null;
      page.blocks.push(toBlock(row));
    }
  }
  return pages;
}
