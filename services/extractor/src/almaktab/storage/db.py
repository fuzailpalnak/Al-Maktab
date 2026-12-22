"""Connection pool and a minimal, ordered SQL migration runner."""

from __future__ import annotations

from functools import lru_cache
from importlib import resources

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from ..config import settings


@lru_cache
def pool() -> ConnectionPool:
    s = settings()
    p = ConnectionPool(
        s.database_url,
        min_size=s.db_pool_min,
        max_size=s.db_pool_max,
        kwargs={"row_factory": dict_row, "autocommit": False},
        open=True,
    )
    return p


def connect() -> psycopg.Connection:
    """A standalone connection (workers keep one each; LISTEN needs a dedicated one)."""
    return psycopg.connect(settings().database_url, row_factory=dict_row)


def migrate() -> list[str]:
    """Apply migrations/NNN_*.sql in order, once each, under an advisory lock."""
    files = sorted(
        (f for f in resources.files("almaktab.storage.migrations").iterdir() if f.name.endswith(".sql")),
        key=lambda f: f.name,
    )
    applied: list[str] = []
    with connect() as conn:
        conn.execute("SELECT pg_advisory_lock(727001)")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())"
        )
        done = {r["name"] for r in conn.execute("SELECT name FROM schema_migrations")}
        conn.commit()
        for f in files:
            if f.name in done:
                continue
            with conn.transaction():
                conn.execute(f.read_text(encoding="utf-8"))
                conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (f.name,))
            applied.append(f.name)
        if password := settings().reader_password:
            conn.execute(sql.SQL("ALTER ROLE almaktab_reader LOGIN PASSWORD {}").format(sql.Literal(password)))
        conn.execute("SELECT pg_advisory_unlock(727001)")
    return applied
