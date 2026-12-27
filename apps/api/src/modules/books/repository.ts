import type pg from "pg";
import type { PassageRow } from "./study.ts";

/** All of the module's SQL. Named queries are prepared once per connection. */

export interface BookRow {
  id: number;
  name: string;
  title_ur: string | null;
  title_ar: string | null;
  title_roman: string | null;
  author: string | null;
  kind: string;
  document_id: number;
  page_count: number;
  pages_lost: number[];
  source: string;
  external_id: string;
  file_name: string;
}

export interface SectionRow {
  ordinal: number;
  parent_ordinal: number | null;
  level: number;
  page: number;
  title_ur: string | null;
  title_ar: string | null;
  title_roman: string | null;
}

export interface Annotation {
  kind: string;
  start: number;
  end: number;
  data: { label?: string; block?: number; surah?: number; ayah_from?: number; ayah_to?: number };
}

export interface BlockRow {
  ordinal: number;
  section_ordinal: number;
  kind: string;
  level: number | null;
  label: string | null;
  lang: string;
  direction: "rtl" | "ltr";
  page_start: number;
  page_end: number;
  text: string;
  annotations: Annotation[];
  table_pos: { table: string; row: number; col: number } | null;
}

const BOOK = `
  SELECT w.id, w.title AS name, w.title_ur, w.title_ar, w.title_roman, w.author, w.kind,
         d.id AS document_id, d.page_count,
         ARRAY(SELECT (p ->> 'page')::int FROM jsonb_array_elements(d.stats -> 'pages_lost') p) AS pages_lost,
         f.source, f.external_id, f.name AS file_name
    FROM works w
    JOIN documents d ON d.id = w.current_document_id
    JOIN source_files f ON f.id = w.source_file_id`;

const BLOCK = `ordinal, section_ordinal, kind, level, label, lang, direction, page_start, page_end,
                    text, annotations, table_pos`;

export class BooksRepository {
  readonly #db: pg.Pool;

  constructor(db: pg.Pool) {
    this.#db = db;
  }

  async list(after: number, limit: number): Promise<BookRow[]> {
    const { rows } = await this.#db.query<BookRow>({
      name: "books-list", text: `${BOOK} WHERE w.id > $1 ORDER BY w.id LIMIT $2`, values: [after, limit],
    });
    return rows;
  }

  async find(id: number): Promise<BookRow | undefined> {
    const { rows } = await this.#db.query<BookRow>({
      name: "books-find", text: `${BOOK} WHERE w.id = $1`, values: [id],
    });
    return rows[0];
  }

  /** Every section, or only those in `ordinals`. */
  async sections(documentId: number, ordinals?: number[]): Promise<SectionRow[]> {
    const columns = "ordinal, parent_ordinal, level, page, title_ur, title_ar, title_roman";
    const { rows } = await this.#db.query<SectionRow>(ordinals
      ? {
        name: "sections-some", values: [documentId, ordinals],
        text: `SELECT ${columns} FROM section_titles WHERE document_id = $1 AND ordinal = ANY($2)`,
      }
      : {
        name: "sections-all", values: [documentId],
        text: `SELECT ${columns} FROM section_titles WHERE document_id = $1 ORDER BY ordinal`,
      });
    return rows;
  }

  /** The blocks that begin on pages from..to, in reading order. */
  async blocks(documentId: number, from: number, to: number): Promise<BlockRow[]> {
    const { rows } = await this.#db.query<BlockRow>({
      name: "blocks-by-page",
      text: `SELECT ${BLOCK}
               FROM blocks WHERE document_id = $1 AND page_start BETWEEN $2 AND $3
              ORDER BY ordinal`,
      values: [documentId, from, to],
    });
    return rows;
  }

  /** The book's Arabic passages with the permanent text each is a copy of. */
  async passages(bookId: number): Promise<PassageRow[]> {
    const { rows } = await this.#db.query<PassageRow>({
      name: "passages-of-book", values: [bookId],
      text: `SELECT p.block_ordinals, p.text_id, t.surah, t.ayah_from, t.ayah_to,
                    ARRAY(SELECT DISTINCT o.work_id FROM passages o WHERE o.text_id = p.text_id ORDER BY 1)::int[] AS books
               FROM passages p JOIN texts t ON t.id = p.text_id
              WHERE p.work_id = $1 ORDER BY p.ordinal`,
    });
    return rows;
  }

  /** Sections with text of their own, not only a title or subsections; 0 is what stands before the first. */
  async sectionsWithText(documentId: number): Promise<number[]> {
    const { rows } = await this.#db.query<{ ordinal: number }>({
      name: "sections-with-text", values: [documentId],
      text: `SELECT DISTINCT b.section_ordinal AS ordinal
               FROM blocks b
               LEFT JOIN section_titles s ON s.document_id = b.document_id AND s.ordinal = b.section_ordinal
              WHERE b.document_id = $1 AND b.kind NOT IN ('heading', 'footnote')
                AND (s.title_roman IS NULL OR b.ordinal <> s.first_block + 1) -- the title in Roman letters
              ORDER BY 1`,
    });
    return rows.map((r) => r.ordinal);
  }

  /**
   * The blocks of sections from..to, in reading order. A footnote goes where its marker is, which may
   * be in another section than the foot of the page it is printed on.
   */
  async sectionBlocks(documentId: number, from: number, to: number): Promise<BlockRow[]> {
    const { rows } = await this.#db.query<BlockRow>({
      name: "blocks-by-section", values: [documentId, from, to],
      text: `WITH span AS (
               SELECT min(page_start) - 1 AS first, max(page_start) + 1 AS last
                 FROM blocks WHERE document_id = $1 AND section_ordinal BETWEEN $2 AND $3
             ), marked AS MATERIALIZED (
               SELECT m.note, bool_or(b.section_ordinal BETWEEN $2 AND $3) AS here
                 FROM span, blocks b, jsonb_array_elements(b.annotations) a,
                      LATERAL (SELECT coalesce((a -> 'data' ->> 'block')::int, ( -- see linkByLabel
                         SELECT min(n.ordinal) FROM blocks n
                          WHERE n.document_id = $1 AND n.page_start = b.page_start AND n.kind = 'footnote'
                            AND n.label = translate(a -> 'data' ->> 'label', '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789')
                      )) AS note) m
                WHERE b.document_id = $1 AND b.page_start BETWEEN span.first AND span.last AND b.kind <> 'footnote'
                  AND a ->> 'kind' = 'footnote_ref' AND m.note IS NOT NULL
                GROUP BY 1
             )
             SELECT ${BLOCK} FROM blocks
              WHERE document_id = $1
                AND ((section_ordinal BETWEEN $2 AND $3 AND ordinal NOT IN (SELECT note FROM marked WHERE NOT here))
                     OR ordinal IN (SELECT note FROM marked WHERE here))
              ORDER BY ordinal`,
    });
    return rows;
  }
}
