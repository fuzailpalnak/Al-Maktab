"""Settings from environment variables (prefix ALMAKTAB_) or a .env file."""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ALMAKTAB_", env_file=".env", extra="ignore")

    database_url: str = "postgresql://almaktab:almaktab@localhost:5433/almaktab"
    db_pool_min: int = 1
    db_pool_max: int = 10
    reader_password: str | None = None  # `migrate` lets the API's read-only role log in with it

    # Google Drive: path to a service-account JSON key with read access to the library folder.
    drive_credentials: str | None = None
    drive_folder_id: str | None = None

    # Local ingestion root (development, or a mounted share).
    local_root: str = "/data"

    worker_poll_seconds: float = 10.0  # fallback poll; NOTIFY wakes workers immediately
    worker_stale_after_minutes: int = 30  # a running job older than this is presumed dead
    # Shaping-capable fonts (see extract/fontbank.py); built with `almaktab fontbank ...`.
    fontbank_dir: str = "var/fontbank"


@lru_cache
def settings() -> Settings:
    return Settings()
