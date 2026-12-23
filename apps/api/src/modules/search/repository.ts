import type pg from "pg";
import type { SectionRow } from "../books/repository.ts";

export interface StoredReference {
  kind: string;
  raw: string;
  start: number;
  end: number;
  grade: string | null;
  items: { ayah_from?: number; ayah_to?: number; [field: string]: string | number | undefined }[];
}

type Titles = Pick<SectionRow, "title_ur" | "title_ar" | "title_roman">;

export interface HitRow {
  work_id: number;
  document_id: number;
  kind: "text" | "footnote";
  exact: boolean;
  section: (Titles & { ordinal: number }) | null;
  page_start: number;
  page_end: number;
  block_ordinals: number[];
  text: string;
  refs: StoredReference[];
  label: string | null;
  footnotes: { ordinal: number; label: string | null; page: number; text: string; refs: StoredReference[] | null }[];
  annotates: { page_start: number; page_end: number; block_ordinals: number[]; text: string } | null;
}

export type BookCount = Titles & { id: number; name: string; hits: number };

/**
 * At most this many matches are ranked, which bounds the cost of a word that is in every passage.
 * `books` counts the same matches.
 */
export const MAX_RANKED = 5000;

// ts_rank, not ts_rank_cd: it also favours words close together, and with the prefixed forms in the
// query it is some 25 times faster.
const MATCHES = `
  SELECT work_id, ordinal, tsv @@ to_tsquery('simple', $2) AS exact,
         ts_rank('{0,0,0,1}', tsv, to_tsquery('simple', $1), 1) AS score
    FROM passages
   WHERE tsv @@ to_tsquery('simple', $1) AND ($3::bigint[] IS NULL OR work_id = ANY ($3))
   LIMIT ${MAX_RANKED}`;

export class SearchRepository {
  readonly #db: pg.Pool;

  constructor(db: pg.Pool) {
    this.#db = db;
  }

  /** One page of matches with everything shown beside them, and the count per book. */
  async search(matching: string, exact: string, bookIds: number[] | null, limit: number, offset: number) {
    const { rows: [row] } = await this.#db.query<{ hits: HitRow[] | null; books: BookCount[] | null }>({
      name: "search",
      values: [matching, exact, bookIds, limit, offset],
      text: `
        WITH matches AS MATERIALIZED (${MATCHES}),
        page AS MATERIALIZED (
          SELECT * FROM matches ORDER BY exact DESC, score DESC, work_id, ordinal LIMIT $4 OFFSET $5
        ),
        hits AS (
          SELECT m.exact, m.score, p.*, own.label,
                 (SELECT to_jsonb(t) FROM (
                    SELECT ordinal, title_ur, title_ar, title_roman FROM section_titles
                     WHERE document_id = p.document_id AND ordinal = coalesce( -- a footnote is read where its marker is
                           (SELECT section_ordinal FROM passages WHERE work_id = p.work_id AND ordinal = p.anchor_ordinal),
                           p.section_ordinal)) t) AS section,
                 (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.ordinal), '[]') FROM (
                    SELECT b.ordinal, b.label, b.page_start AS page, b.text,
                           (SELECT n.refs FROM passages n WHERE n.work_id = p.work_id AND n.kind = 'footnote'
                               AND n.block_ordinals = ARRAY[b.ordinal]) AS refs
                      FROM blocks b
                     WHERE b.document_id = p.document_id AND b.ordinal = ANY (p.footnotes)) f) AS footnotes,
                 (SELECT to_jsonb(a) FROM (
                    SELECT page_start, page_end, block_ordinals, text FROM passages
                     WHERE work_id = p.work_id AND ordinal = p.anchor_ordinal) a) AS annotates
            FROM page m
            JOIN passages p ON p.work_id = m.work_id AND p.ordinal = m.ordinal
            LEFT JOIN blocks own ON p.kind = 'footnote'
                 AND own.document_id = p.document_id AND own.ordinal = p.block_ordinals[1]
        )
        SELECT (SELECT jsonb_agg(to_jsonb(h) - 'tsv' - 'text_search' - 'refs_search'
                                 ORDER BY h.exact DESC, h.score DESC, h.work_id, h.ordinal) FROM hits h) AS hits,
               (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.hits DESC, c.id) FROM (
                  SELECT w.id, w.title AS name, w.title_ur, w.title_ar, w.title_roman, count(*)::int AS hits
                    FROM matches m JOIN works w ON w.id = m.work_id GROUP BY w.id) c) AS books`,
    });
    return { hits: row?.hits ?? [], books: row?.books ?? [] };
  }
}
