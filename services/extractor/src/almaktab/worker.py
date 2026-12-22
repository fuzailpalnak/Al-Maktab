"""Extraction workers.

Each worker process holds one connection, claims a job with FOR UPDATE SKIP LOCKED, fetches the
PDF (Drive or local), extracts it (CPU-bound, so one process per core), and stores the result in
one transaction. Workers sleep on LISTEN almaktab_jobs and wake as soon as a job is queued.
Scale out by running more worker containers; Postgres hands each job to exactly one of them.
"""

from __future__ import annotations

import logging
import multiprocessing as mp
import os
import select
import socket
import time
import traceback

from .config import settings
from .extract.pipeline import extract_pdf
from .ingest import drive, local
from .storage import repository as repo
from .storage.db import connect

log = logging.getLogger("almaktab.worker")


def fetch_bytes(file: dict) -> bytes:
    if file["source"] == "gdrive":
        return drive.download(file["external_id"])
    if file["source"] == "local":
        return local.read(file["external_id"])
    raise ValueError(f"unknown source {file['source']!r}")


def process_one(conn, worker_id: str) -> bool:
    """Claim and run one job. Returns False when the queue is empty."""
    job = repo.claim_job(conn, worker_id)
    conn.commit()
    if job is None:
        return False
    file = job["file"]
    started = time.perf_counter()
    try:
        data = fetch_bytes(file)
        title = file["name"].rsplit(".", 1)[0]
        doc = extract_pdf(data, title=title)
        document_id = repo.save_document(conn, file["id"], doc)
        repo.finish_job(conn, job["id"], document_id)
        conn.commit()
        log.info("job %s: %s -> document %s (%d pages, %d blocks) in %.1fs", job["id"], file["name"],
                 document_id, doc.page_count, len(doc.blocks), time.perf_counter() - started)
    except Exception:  # noqa: BLE001 - every failure is recorded on the job and retried
        conn.rollback()
        err = traceback.format_exc()
        repo.fail_job(conn, job, err)
        conn.commit()
        log.error("job %s (%s) failed:\n%s", job["id"], file["name"], err)
    return True


def _loop(worker_id: str, once: bool) -> None:
    s = settings()
    conn = connect()
    listener = connect()
    listener.autocommit = True
    listener.execute("LISTEN almaktab_jobs")
    last_sweep = 0.0
    while True:
        if time.monotonic() - last_sweep > 60:
            n = repo.requeue_stale(conn, s.worker_stale_after_minutes)
            conn.commit()
            if n:
                log.warning("requeued %d stale job(s)", n)
            last_sweep = time.monotonic()
        while process_one(conn, worker_id):
            pass
        if once:
            return
        # Sleep until NOTIFY (a job was queued) or the poll interval passes (retries come due).
        select.select([listener.fileno()], [], [], s.worker_poll_seconds)
        for _ in listener.notifies(timeout=0):
            pass


def _child(index: int, once: bool) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(processName)s %(levelname)s %(message)s")
    _loop(f"{socket.gethostname()}:{os.getpid()}:{index}", once)


def run(concurrency: int = 0, once: bool = False) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(processName)s %(levelname)s %(message)s")
    n = concurrency or os.cpu_count() or 1
    if n == 1:
        _child(0, once)
        return
    procs = [mp.Process(target=_child, args=(i, once), name=f"worker-{i}") for i in range(n)]
    for p in procs:
        p.start()
    for p in procs:
        p.join()
