"""Google Drive as the library's file store: list a folder tree, download a file's bytes.

Authentication is a service account with read-only scope; share the library folder with the
service account's e-mail address. Drive's md5Checksum tells us whether a file changed, so a
re-sync only queues files that are new or edited.
"""

from __future__ import annotations

import io
from collections.abc import Iterator
from datetime import datetime

from ..config import settings
from ..storage import repository as repo
from ..storage.db import pool

SCOPES = ["https://www.googleapis.com/auth/drive.readonly"]
FOLDER = "application/vnd.google-apps.folder"
FIELDS = "nextPageToken, files(id, name, mimeType, md5Checksum, size, modifiedTime)"


def _service():
    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    creds_path = settings().drive_credentials
    if not creds_path:
        raise RuntimeError("Set ALMAKTAB_DRIVE_CREDENTIALS to a service-account JSON key file.")
    creds = service_account.Credentials.from_service_account_file(creds_path, scopes=SCOPES)
    return build("drive", "v3", credentials=creds, cache_discovery=False)


def walk_pdfs(folder_id: str, service=None) -> Iterator[dict]:
    """Yield every PDF under a folder, recursively (shared drives included)."""
    service = service or _service()
    stack = [folder_id]
    while stack:
        parent = stack.pop()
        token = None
        while True:
            resp = service.files().list(
                q=f"'{parent}' in parents and trashed = false",
                fields=FIELDS, pageSize=1000, pageToken=token,
                supportsAllDrives=True, includeItemsFromAllDrives=True,
            ).execute()
            for f in resp.get("files", []):
                if f["mimeType"] == FOLDER:
                    stack.append(f["id"])
                elif f["mimeType"] == "application/pdf":
                    yield f
            token = resp.get("nextPageToken")
            if not token:
                break


def sync_folder(folder_id: str | None = None) -> int:
    """Register every PDF in the folder; queue extraction for new or changed ones."""
    folder_id = folder_id or settings().drive_folder_id
    if not folder_id:
        raise RuntimeError("No folder id given and ALMAKTAB_DRIVE_FOLDER_ID is not set.")
    queued = 0
    with pool().connection() as conn:
        for f in walk_pdfs(folder_id):
            fid, needed = repo.upsert_source_file(
                conn, source="gdrive", external_id=f["id"], name=f["name"], md5=f.get("md5Checksum"),
                size_bytes=int(f["size"]) if f.get("size") else None,
                modified_at=datetime.fromisoformat(f["modifiedTime"]),
            )
            if needed and repo.enqueue_extract(conn, fid):
                queued += 1
        conn.commit()
    return queued


def download(file_id: str) -> bytes:
    from googleapiclient.http import MediaIoBaseDownload

    request = _service().files().get_media(fileId=file_id, supportsAllDrives=True)
    buf = io.BytesIO()
    downloader = MediaIoBaseDownload(buf, request, chunksize=8 * 1024 * 1024)
    done = False
    while not done:
        _, done = downloader.next_chunk()
    return buf.getvalue()
