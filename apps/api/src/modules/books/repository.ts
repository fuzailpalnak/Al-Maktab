import type pg from "pg";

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
      text: `SELECT ordinal, section_ordinal, kind, level, label, lang, direction, page_start, page_end,
                    text, annotations, table_pos
               FROM blocks WHERE document_id = $1 AND page_start BETWEEN $2 AND $3
              ORDER BY ordinal`,
      values: [documentId, from, to],
    });
    return rows;
  }
}
