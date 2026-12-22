"""HTTP API over the stored library: ingestion triggers, reading, search, Quran cross-references."""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import ORJSONResponse
from pydantic import BaseModel

from . import __version__
from .storage import repository as repo
from .storage.db import pool

app = FastAPI(title="Al-Maktab", version=__version__, default_response_class=ORJSONResponse)


@app.get("/health")
def health() -> dict:
    with pool().connection() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok", "version": __version__}


class DriveSync(BaseModel):
    folder_id: str | None = None


@app.post("/ingest/drive")
def ingest_drive(body: DriveSync) -> dict:
    """Scan the Drive folder; new or changed PDFs are queued for extraction."""
    from .ingest.drive import sync_folder

    return {"queued": sync_folder(body.folder_id)}


@app.get("/jobs")
def jobs(status: Literal["queued", "running", "done", "failed"] | None = None, limit: int = 100) -> list[dict]:
    with pool().connection() as conn:
        return conn.execute(
            """
            SELECT j.id, j.status, j.attempts, j.document_id, j.updated_at, f.name, left(j.last_error, 500) AS error
              FROM jobs j JOIN source_files f ON f.id = j.source_file_id
             WHERE %(s)s::text IS NULL OR j.status = %(s)s
             ORDER BY j.id DESC LIMIT %(n)s
            """,
            {"s": status, "n": limit},
        ).fetchall()


@app.get("/documents")
def documents(limit: int = Query(50, le=500), offset: int = 0) -> list[dict]:
    with pool().connection() as conn:
        return repo.list_documents(conn, limit, offset)


@app.get("/documents/{document_id}")
def document(document_id: int) -> dict:
    """Metadata, extraction stats and the table of contents (section tree)."""
    with pool().connection() as conn:
        doc = repo.get_document(conn, document_id)
    if doc is None:
        raise HTTPException(404, "document not found")
    return doc


@app.get("/documents/{document_id}/blocks")
def blocks(document_id: int, start: int = 0, limit: int = Query(200, le=2000),
           section: int | None = None) -> list[dict]:
    """The digital text in reading order: paragraphs, headings, footnotes, with page boxes."""
    with pool().connection() as conn:
        return repo.get_blocks(conn, document_id, start=start, limit=limit, section=section)


@app.get("/documents/{document_id}/pages/{page}")
def page(document_id: int, page: int) -> list[dict]:
    """Everything printed on one page of the original PDF (1-based), for side-by-side reading."""
    with pool().connection() as conn:
        return repo.get_blocks(conn, document_id, page=page, limit=2000)


@app.get("/search")
def search(
    q: str = Query(..., min_length=1, max_length=500),
    mode: Literal["words", "phrase", "fuzzy"] = "words",
    document_id: int | None = None,
    kind: list[str] | None = Query(None, description="restrict to block kinds, e.g. footnote"),
    limit: int = Query(200, le=1000),
) -> dict:
    """Search all books and notes. Results are grouped: document -> section -> matching blocks,
    so one query shows every topic and note where the text appears."""
    with pool().connection() as conn:
        return repo.search(conn, q, mode=mode, limit=limit, document_id=document_id, kinds=kind)


@app.get("/quran/{surah}/{ayah}")
def quran(surah: int, ayah: int) -> list[dict]:
    """Every place in the library that cites this ayah."""
    if not (1 <= surah <= 114 and 1 <= ayah <= 286):
        raise HTTPException(422, "surah 1-114, ayah 1-286")
    with pool().connection() as conn:
        return repo.quran_citations(conn, surah, ayah)
