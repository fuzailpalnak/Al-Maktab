import type { Reference, SearchHit, SearchResult } from "@almaktab/contracts";
import { BadRequest } from "../../lib/errors.ts";
import { utf16Offsets } from "../../lib/offsets.ts";
import { toTitle } from "../books/mapper.ts";
import { findHighlights, parseQuery, type Term } from "./query.ts";
import { type BookCount, type HitRow, MAX_RANKED, type SearchRepository, type StoredReference } from "./repository.ts";

export class SearchService {
  readonly #repo: SearchRepository;

  constructor(repo: SearchRepository) {
    this.#repo = repo;
  }

  async search(q: string, bookIds: number[] | null, limit: number, cursor?: string): Promise<SearchResult> {
    const query = parseQuery(q);
    if (!query) throw new BadRequest("q needs at least one word to look for");
    const offset = cursor === undefined ? 0 : readCursor(cursor);
    const { hits, books } = await this.#repo.search(query.matching, query.exact, bookIds, limit, offset);
    const total = books.reduce((sum, b) => sum + b.hits, 0);
    const byId = new Map(books.map((b) => [b.id, b]));
    return {
      query: q, total, totalIsMinimum: total >= MAX_RANKED,
      books: books.map((b) => ({ id: b.id, title: toTitle(b), name: b.name, hits: b.hits })),
      nextCursor: offset + hits.length < total && hits.length > 0 ? writeCursor(offset + hits.length) : null,
      hits: hits.map((h) => toHit(h, byId.get(h.work_id)!, query.terms)),
    };
  }
}

// Opaque to clients, so that paging can change without changing the contract.
const writeCursor = (offset: number) => Buffer.from(`o${offset}`).toString("base64url");
function readCursor(cursor: string): number {
  const offset = /^o(\d{1,6})$/.exec(Buffer.from(cursor, "base64url").toString())?.[1];
  if (!offset) throw new BadRequest("cursor is not one this API gave out");
  return Number(offset);
}

const pageRange = (row: { page_start: number; page_end: number }) =>
  Array.from({ length: row.page_end - row.page_start + 1 }, (_, i) => row.page_start + i);

function toReferences(text: string, refs: StoredReference[] | null): Reference[] {
  const at = utf16Offsets(text);
  return (refs ?? []).map(({ kind, raw, start, end, grade, items }) => ({
    kind, raw, grade, start: at(start), end: at(end),
    items: items.map(({ ayah_from, ayah_to, ...rest }) => ({
      ...rest, ...(ayah_from !== undefined && { ayahFrom: ayah_from, ayahTo: ayah_to }),
    })) as Reference["items"],
  }));
}

function toHit(row: HitRow, book: BookCount, terms: Term[]): SearchHit {
  const references = toReferences(row.text, row.refs);
  return {
    kind: row.kind, exact: row.exact,
    book: { id: book.id, title: toTitle(book), name: book.name, edition: row.document_id },
    section: row.section && { id: row.section.ordinal, title: toTitle(row.section) },
    pages: pageRange(row), blockIds: row.block_ordinals,
    text: row.text, highlights: findHighlights(row.text, terms, references), references,
    footnotes: row.footnotes.map((f) => ({
      id: f.ordinal, label: f.label, page: f.page, text: f.text, references: toReferences(f.text, f.refs),
    })),
    label: row.label,
    annotates: row.annotates && {
      pages: pageRange(row.annotates), blockIds: row.annotates.block_ordinals, text: row.annotates.text,
    },
  };
}
