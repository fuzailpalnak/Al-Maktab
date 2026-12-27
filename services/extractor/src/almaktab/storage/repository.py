"""All SQL lives here. Writes use COPY for bulk rows; reads return plain dicts."""

from __future__ import annotations

import re
from dataclasses import asdict
from datetime import datetime

import orjson
import psycopg
from psycopg.types.json import Jsonb

from ..extract.identity import core, likeness, shingles, verse_of
from ..extract.model import Annotation, Block, Document, PageBox
from ..extract.passages import build_passages
from ..extract.text import to_search

# --- source files & jobs ----------------------------------------------------------------------


def upsert_source_file(
    conn: psycopg.Connection, *, source: str, external_id: str, name: str, md5: str | None,
    size_bytes: int | None = None, mime_type: str | None = "application/pdf",
    modified_at: datetime | None = None,
) -> tuple[int, bool]:
    """Insert or refresh a file. Returns (id, needs_extraction)."""
    row = conn.execute(
        """
        INSERT INTO source_files (source, external_id, name, md5, size_bytes, mime_type, modified_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (source, external_id) DO UPDATE
           SET name = EXCLUDED.name, size_bytes = EXCLUDED.size_bytes, mime_type = EXCLUDED.mime_type,
               modified_at = EXCLUDED.modified_at, last_seen_at = now(),
               md5 = EXCLUDED.md5
        RETURNING id, (xmax = 0) AS inserted,
                  (SELECT md5 FROM source_files WHERE source = %s AND external_id = %s) AS old_md5
        """,
        (source, external_id, name, md5, size_bytes, mime_type, modified_at, source, external_id),
    ).fetchone()
    has_current = conn.execute(
        "SELECT 1 FROM documents WHERE source_file_id = %s AND is_current", (row["id"],)
    ).fetchone()
    changed = row["inserted"] or row["old_md5"] != md5
    return row["id"], bool(changed or not has_current)


def enqueue_extract(conn: psycopg.Connection, source_file_id: int, payload: dict | None = None) -> bool:
    """Queue an extraction unless one is already pending for this file."""
    cur = conn.execute(
        """
        INSERT INTO jobs (kind, source_file_id, payload) VALUES ('extract', %s, %s)
        ON CONFLICT (kind, source_file_id) WHERE status IN ('queued', 'running') DO NOTHING
        """,
        (source_file_id, Jsonb(payload or {})),
    )
    return cur.rowcount == 1


def claim_job(conn: psycopg.Connection, worker: str) -> dict | None:
    return conn.execute(
        """
        UPDATE jobs SET status = 'running', locked_by = %s, locked_at = now(),
                        attempts = attempts + 1, updated_at = now()
         WHERE id = (SELECT id FROM jobs
                      WHERE status = 'queued' AND run_after <= now()
                      ORDER BY run_after, id
                      FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING jobs.*,
                  (SELECT row_to_json(f) FROM source_files f WHERE f.id = jobs.source_file_id) AS file
        """,
        (worker,),
    ).fetchone()


def finish_job(conn: psycopg.Connection, job_id: int, document_id: int) -> None:
    conn.execute(
        "UPDATE jobs SET status = 'done', document_id = %s, last_error = NULL, updated_at = now() WHERE id = %s",
        (document_id, job_id),
    )


def fail_job(conn: psycopg.Connection, job: dict, error: str) -> None:
    """Retry with exponential backoff (1, 4, 16 min ...) until max_attempts, then fail."""
    final = job["attempts"] >= job["max_attempts"]
    conn.execute(
        """
        UPDATE jobs SET status = %s, last_error = %s, locked_by = NULL, locked_at = NULL,
                        run_after = now() + make_interval(mins => power(4, attempts - 1)::int),
                        updated_at = now()
         WHERE id = %s
        """,
        ("failed" if final else "queued", error[:4000], job["id"]),
    )


def requeue_stale(conn: psycopg.Connection, minutes: int) -> int:
    cur = conn.execute(
        """
        UPDATE jobs SET status = 'queued', locked_by = NULL, locked_at = NULL, updated_at = now()
         WHERE status = 'running' AND locked_at < now() - make_interval(mins => %s)
        """,
        (minutes,),
    )
    return cur.rowcount


# --- documents ----------------------------------------------------------------------------------


def save_document(conn: psycopg.Connection, source_file_id: int, doc: Document) -> int:
    """Store one extraction atomically and make it the file's current document, and the current
    text of its book if this is the file the book is read from."""
    with conn.transaction():
        conn.execute("UPDATE source_files SET sha256 = %s WHERE id = %s", (doc.sha256, source_file_id))
        conn.execute(
            "UPDATE documents SET is_current = false WHERE source_file_id = %s AND is_current", (source_file_id,)
        )
        document_id = conn.execute(
            """
            INSERT INTO documents (source_file_id, sha256, extractor_version, title, page_count,
                                   producer, tagged, page_labels, stats)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
            """,
            (source_file_id, doc.sha256, doc.extractor_version, doc.title, doc.page_count,
             doc.producer, doc.tagged, doc.page_labels, Jsonb(doc.stats)),
        ).fetchone()["id"]

        with conn.cursor().copy(
            "COPY sections (document_id, ordinal, parent_ordinal, level, title, heading_block,"
            " first_block, last_block) FROM STDIN"
        ) as cp:
            for s in doc.sections:
                cp.write_row((document_id, s.ordinal, s.parent, s.level, s.title, s.heading_block,
                              s.first_block, s.last_block))

        quran: list[tuple] = []
        with conn.cursor().copy(
            "COPY blocks (document_id, ordinal, section_ordinal, kind, level, label, lang, direction,"
            " page_start, page_end, text, text_search, boxes, annotations, table_pos, struct_role,"
            " verified_words, total_words) FROM STDIN"
        ) as cp:
            for b in doc.blocks:
                anns = [asdict(a) for a in b.annotations]
                cp.write_row((
                    document_id, b.ordinal, b.section, b.kind, b.level, b.label, b.lang, b.direction,
                    b.page_start, b.page_end, b.text, to_search(b.text),
                    orjson.dumps([asdict(x) for x in b.boxes]).decode(),
                    orjson.dumps(anns).decode(),
                    orjson.dumps(b.table).decode() if b.table else None,
                    b.struct_role, b.verified_words, b.total_words,
                ))
                for a in b.annotations:
                    if a.kind == "quran_ref":
                        quran.append((document_id, b.ordinal, a.data["surah"], a.data["ayah_from"],
                                      a.data["ayah_to"]))
        if quran:
            with conn.cursor().copy(
                "COPY quran_refs (document_id, block_ordinal, surah, ayah_from, ayah_to) FROM STDIN"
            ) as cp:
                for row in quran:
                    cp.write_row(row)

        work_id, is_source = _assign_work(conn, source_file_id, doc)
        conn.execute("UPDATE documents SET work_id = %s WHERE id = %s", (work_id, document_id))
        if is_source:
            conn.execute("UPDATE works SET current_document_id = %s WHERE id = %s", (document_id, work_id))
            save_passages(conn, work_id, document_id, doc.blocks)
    return document_id


# --- books (works) and passages ------------------------------------------------------------------


def _assign_work(conn: psycopg.Connection, source_file_id: int, doc: Document) -> tuple[int, bool]:
    """The book this file belongs to, and whether the book is read from this very file.

    A file keeps its book for good, so re-extracting or updating it never changes the book's id.
    A new file with the same bytes as a known one joins that book as a second copy; a copy whose
    content has since changed becomes a book of its own.
    """
    # Two workers may be storing two copies of one new PDF at the same moment.
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 727002))", (doc.sha256,))
    own = conn.execute(
        """
        SELECT w.id, w.source_file_id, src.sha256
          FROM source_files f JOIN works w ON w.id = f.work_id
          LEFT JOIN source_files src ON src.id = w.source_file_id
         WHERE f.id = %s
        """,
        (source_file_id,),
    ).fetchone()
    if own and own["source_file_id"] == source_file_id:
        return own["id"], True
    if own and own["sha256"] == doc.sha256:
        return own["id"], False
    twin = conn.execute(
        """
        SELECT w.id FROM works w JOIN source_files src ON src.id = w.source_file_id
         WHERE src.sha256 = %s AND src.id <> %s ORDER BY w.id LIMIT 1
        """,
        (doc.sha256, source_file_id),
    ).fetchone()
    work_id = twin["id"] if twin else conn.execute(
        "INSERT INTO works (title, source_file_id) VALUES (%s, %s) RETURNING id", (doc.title, source_file_id)
    ).fetchone()["id"]
    conn.execute("UPDATE source_files SET work_id = %s WHERE id = %s", (work_id, source_file_id))
    return work_id, twin is None


def save_passages(conn: psycopg.Connection, work_id: int, document_id: int, blocks: list[Block]) -> int:
    """Replace the book's passages with those of `blocks`, each matched to its permanent text."""
    passages = build_passages(blocks)
    # one book at a time, so that two books being stored together do not both create a text they share
    conn.execute("SELECT pg_advisory_xact_lock(727003)")
    text_ids = [
        _text_id(conn, p.text_search, p.text, [asdict(r) for r in p.references]) if p.kind == "text" else None
        for p in passages
    ]
    conn.execute("DELETE FROM passages WHERE work_id = %s", (work_id,))
    with conn.cursor().copy(
        "COPY passages (work_id, ordinal, document_id, kind, section_ordinal, page_start, page_end,"
        " block_ordinals, footnotes, anchor_ordinal, text, text_search, refs_search, refs, text_id) FROM STDIN"
    ) as cp:
        for p, text_id in zip(passages, text_ids, strict=True):
            cp.write_row((
                work_id, p.ordinal, document_id, p.kind, p.section, p.page_start, p.page_end,
                p.blocks, p.footnotes, p.anchor, p.text, p.text_search, p.refs_search,
                orjson.dumps([asdict(r) for r in p.references]).decode(), text_id,
            ))
    return len(passages)


def _text_id(conn: psycopg.Connection, folded: str, text: str, references: list[dict]) -> int:
    """The id of the text this passage is a copy of; a new one if no book has printed it before."""
    words, verse = core(folded), verse_of(references, text)
    own = shingles(words)
    best, best_score = None, 0.0
    for t in conn.execute(
        "SELECT id, surah, ayah_from, ayah_to, shingles FROM texts WHERE shingles && %s::bigint[] ORDER BY id", (own,)
    ):
        same_verse = verse is not None and (t["surah"], t["ayah_from"], t["ayah_to"]) == (
            verse.surah, verse.ayah_from, verse.ayah_to)
        score = likeness(set(own), set(t["shingles"]), same_verse)
        if score > best_score:
            best, best_score = t["id"], score
    if best is not None:
        return best
    return conn.execute(
        """INSERT INTO texts (surah, ayah_from, ayah_to, words, shingles)
           VALUES (%s, %s, %s, %s, %s) RETURNING id""",
        (*((verse.surah, verse.ayah_from, verse.ayah_to) if verse else (None, None, None)), words, own),
    ).fetchone()["id"]


def rebuild_passages(conn: psycopg.Connection) -> dict[str, int]:
    """Build every book's passages again from its stored blocks, e.g. after their rules changed."""
    counts = {}
    for w in conn.execute(
        "SELECT id, title, current_document_id AS doc FROM works WHERE current_document_id IS NOT NULL ORDER BY id"
    ).fetchall():
        rows = conn.execute(
            """SELECT ordinal, section_ordinal, kind, level, label, lang, direction, text, boxes, annotations
                 FROM blocks WHERE document_id = %s ORDER BY ordinal""",
            (w["doc"],),
        ).fetchall()
        blocks = [Block(
            ordinal=r["ordinal"], kind=r["kind"], text=r["text"], lang=r["lang"], direction=r["direction"],
            boxes=[PageBox(**x) for x in r["boxes"]], level=r["level"], label=r["label"],
            annotations=[Annotation(**a) for a in r["annotations"]], section=r["section_ordinal"],
        ) for r in rows]
        counts[f"{w['id']} {w['title']}"] = save_passages(conn, w["id"], w["doc"], blocks)
    return counts


def list_works(conn: psycopg.Connection) -> list[dict]:
    return conn.execute(
        """SELECT w.id, w.title, w.title_ur, w.title_ar, w.title_roman, w.author, d.page_count
             FROM works w LEFT JOIN documents d ON d.id = w.current_document_id ORDER BY w.id"""
    ).fetchall()


def set_work_titles(conn: psycopg.Connection, work_id: int, values: dict[str, str]) -> bool:
    """Set the given fields only; an empty string clears one."""
    assert values and values.keys() <= {"title_ur", "title_ar", "title_roman", "author"}
    sets = ", ".join(f"{k} = nullif(%({k})s, '')" for k in values)
    return conn.execute(f"UPDATE works SET {sets} WHERE id = %(id)s", {**values, "id": work_id}).rowcount == 1


def list_documents(conn: psycopg.Connection, limit: int = 50, offset: int = 0) -> list[dict]:
    return conn.execute(
        """
        SELECT d.id, d.title, d.page_count, d.tagged, d.extractor_version, d.created_at,
               f.source, f.external_id, f.name AS file_name,
               d.stats -> 'blocks' AS blocks, d.stats -> 'verified_ratio' AS verified_ratio,
               d.stats -> 'coverage' AS coverage, d.stats -> 'needs_review' AS needs_review
          FROM documents d JOIN source_files f ON f.id = d.source_file_id
         WHERE d.is_current
         ORDER BY d.title, d.id
         LIMIT %s OFFSET %s
        """,
        (limit, offset),
    ).fetchall()


def get_document(conn: psycopg.Connection, document_id: int) -> dict | None:
    doc = conn.execute(
        """
        SELECT d.*, f.source, f.external_id, f.name AS file_name
          FROM documents d JOIN source_files f ON f.id = d.source_file_id WHERE d.id = %s
        """,
        (document_id,),
    ).fetchone()
    if doc is None:
        return None
    doc["sections"] = conn.execute(
        """
        SELECT s.ordinal, s.parent_ordinal, s.level, s.title, s.first_block, s.last_block,
               b.page_start AS page
          FROM sections s LEFT JOIN blocks b
            ON b.document_id = s.document_id AND b.ordinal = s.heading_block
         WHERE s.document_id = %s ORDER BY s.ordinal
        """,
        (document_id,),
    ).fetchall()
    return doc


_BLOCK_COLS = """ordinal, section_ordinal, kind, level, label, lang, direction, page_start, page_end,
                 text, boxes, annotations, table_pos"""


def get_blocks(conn: psycopg.Connection, document_id: int, *, start: int = 0, limit: int = 200,
               section: int | None = None, page: int | None = None) -> list[dict]:
    where, args = ["document_id = %s", "ordinal >= %s"], [document_id, start]
    if section is not None:
        where.append("section_ordinal = %s")
        args.append(section)
    if page is not None:
        where.append("%s BETWEEN page_start AND page_end")
        args.append(page)
    args.append(limit)
    return conn.execute(
        f"SELECT {_BLOCK_COLS} FROM blocks WHERE {' AND '.join(where)} ORDER BY ordinal LIMIT %s", args
    ).fetchall()


def quran_citations(conn: psycopg.Connection, surah: int, ayah: int, limit: int = 100) -> list[dict]:
    return conn.execute(
        """
        SELECT q.document_id, d.title, q.block_ordinal, b.page_start, b.text, q.ayah_from, q.ayah_to,
               s.title AS section_title
          FROM quran_refs q
          JOIN documents d ON d.id = q.document_id AND d.is_current
          JOIN blocks b ON b.document_id = q.document_id AND b.ordinal = q.block_ordinal
          LEFT JOIN sections s ON s.document_id = b.document_id AND s.ordinal = b.section_ordinal
         WHERE q.surah = %s AND %s BETWEEN q.ayah_from AND q.ayah_to
         ORDER BY d.title, q.block_ordinal LIMIT %s
        """,
        (surah, ayah, limit),
    ).fetchall()


# --- search -------------------------------------------------------------------------------------

_SEARCH_SQL = """
WITH hits AS (
    SELECT b.document_id, b.ordinal, b.section_ordinal, b.kind, b.label, b.page_start, b.text,
           {score} AS score
      FROM blocks b
      JOIN documents d ON d.id = b.document_id AND d.is_current
     WHERE {predicate} {filters}
       -- the same PDF stored twice (identical bytes) is shown once
       AND NOT EXISTS (SELECT 1 FROM documents o
                        WHERE o.sha256 = d.sha256 AND o.is_current AND o.id < d.id)
     ORDER BY score DESC, b.document_id, b.ordinal
     LIMIT %(limit)s
)
SELECT h.*, d.title AS document_title, s.title AS section_title, s.level AS section_level,
       s.parent_ordinal AS section_parent, count(*) OVER () AS total_hits
  FROM hits h
  JOIN documents d ON d.id = h.document_id
  LEFT JOIN sections s ON s.document_id = h.document_id AND s.ordinal = h.section_ordinal
 ORDER BY h.score DESC, h.document_id, h.ordinal
"""


def search(conn: psycopg.Connection, query: str, *, mode: str = "words", limit: int = 200,
           document_id: int | None = None, kinds: list[str] | None = None) -> dict:
    """Search every current document; results grouped by document, then section.

    mode = words  : all words, any order (websearch syntax: "exact phrase", -exclude, or)
           phrase : the words adjacent, in order
           fuzzy  : trigram similarity, tolerant of spelling variants
    Matching runs on folded text, so diacritics and letter variants (ی/ي, ک/ك, ہ/ه, ة/ه) never
    block a match, and Roman Urdu ignores apostrophes.
    """
    folded = to_search(query)
    if not folded:
        return {"query": query, "total_hits": 0, "documents": []}
    params: dict = {"limit": limit, "q": folded, "raw": _websearch_folded(query)}
    if mode == "fuzzy":
        predicate, score = "b.text_search %% %(q)s", "similarity(b.text_search, %(q)s)"
    else:
        tsq = ("phraseto_tsquery('simple', %(q)s)" if mode == "phrase"
               else "websearch_to_tsquery('simple', %(raw)s)")
        predicate = f"b.tsv @@ {tsq}"
        score = f"ts_rank_cd(b.tsv, {tsq}, 32)"
    filters = ""
    if document_id is not None:
        filters += " AND b.document_id = %(doc)s"
        params["doc"] = document_id
    if kinds:
        filters += " AND b.kind = ANY(%(kinds)s)"
        params["kinds"] = kinds
    rows = conn.execute(_SEARCH_SQL.format(score=score, predicate=predicate, filters=filters), params).fetchall()

    terms = folded.split()
    documents: dict[int, dict] = {}
    for r in rows:
        d = documents.setdefault(r["document_id"], {
            "document_id": r["document_id"], "title": r["document_title"], "hits": 0, "best_score": r["score"],
            "sections": {},
        })
        d["hits"] += 1
        sec = d["sections"].setdefault(r["section_ordinal"], {
            "section": r["section_ordinal"], "title": r["section_title"], "level": r["section_level"],
            "hits": [],
        })
        sec["hits"].append({
            "block": r["ordinal"], "kind": r["kind"], "label": r["label"], "page": r["page_start"],
            "score": round(float(r["score"]), 4), **snippet(r["text"], terms),
        })
    out = []
    for d in sorted(documents.values(), key=lambda x: (-x["hits"], -x["best_score"])):
        d["sections"] = list(d["sections"].values())
        d.pop("best_score")
        out.append(d)
    return {"query": query, "folded": folded, "mode": mode,
            "total_hits": rows[0]["total_hits"] if rows else 0, "documents": out}


def _websearch_folded(query: str) -> str:
    """Fold each word of a websearch query but keep its operators ("...", -, or)."""
    parts = re.split(r'(\s+|"|-(?=\S))', query)
    return "".join(p if p in ('"', "-") or p.isspace() or p.lower() == "or" else to_search(p) for p in parts)


def snippet(text: str, terms: list[str], width: int = 160) -> dict:
    """A window of display text around the first match, with match offsets in that window.

    Matches are found on folded text; a per-character fold map carries the offsets back to the
    display text, so highlights land on the original (diacritised) words.
    """
    folded_chars: list[str] = []
    index: list[int] = []
    for i, ch in enumerate(text):
        f = to_search(ch) if not ch.isspace() else " "
        for c in f or "":
            folded_chars.append(c)
            index.append(i)
    folded = "".join(folded_chars)
    spans: list[tuple[int, int]] = []
    for t in terms:
        for m in re.finditer(re.escape(t), folded):
            spans.append((index[m.start()], index[m.end() - 1] + 1))
    spans.sort()
    if not spans:
        return {"snippet": text[:width], "highlights": []}
    centre = spans[0][0]
    lo = max(0, centre - width // 3)
    hi = min(len(text), lo + width)
    # extend to whole words
    while lo > 0 and not text[lo - 1].isspace():
        lo -= 1
    while hi < len(text) and not text[hi].isspace():
        hi += 1
    window = text[lo:hi]
    marks = [(a - lo, b - lo) for a, b in spans if a >= lo and b <= hi]
    # extend each highlight to the end of its combining marks
    marks = [(a, _extend_marks(window, b)) for a, b in marks]
    return {"snippet": ("…" if lo else "") + window + ("…" if hi < len(text) else ""),
            "highlights": [[a + (1 if lo else 0), b + (1 if lo else 0)] for a, b in marks]}


def _extend_marks(s: str, end: int) -> int:
    import unicodedata

    while end < len(s) and unicodedata.category(s[end]) in ("Mn", "Me"):
        end += 1
    return end
