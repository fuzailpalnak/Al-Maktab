"""Local folder ingestion (development, or a mounted share). Same flow as Drive."""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime
from pathlib import Path

from ..config import settings
from ..storage import repository as repo
from ..storage.db import pool


def _md5(path: Path) -> str:
    h = hashlib.md5(usedforsecurity=False)
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ingest_folder(folder: Path) -> int:
    root = Path(settings().local_root).resolve()
    folder = folder.resolve()
    queued = 0
    with pool().connection() as conn:
        for path in sorted(folder.rglob("*.pdf")):
            rel = path.relative_to(root) if path.is_relative_to(root) else path
            st = path.stat()
            fid, needed = repo.upsert_source_file(
                conn, source="local", external_id=str(rel), name=path.name, md5=_md5(path),
                size_bytes=st.st_size, modified_at=datetime.fromtimestamp(st.st_mtime, UTC),
            )
            if needed and repo.enqueue_extract(conn, fid):
                queued += 1
        conn.commit()
    return queued


def read(external_id: str) -> bytes:
    path = Path(external_id)
    if not path.is_absolute():
        path = Path(settings().local_root) / path
    return path.read_bytes()
