"""Command line entry point: `almaktab <command>`."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import orjson


def _cmd_extract(args: argparse.Namespace) -> int:
    from .extract.pipeline import extract_pdf

    out_dir = Path(args.out) if args.out else None
    if out_dir:
        out_dir.mkdir(parents=True, exist_ok=True)
    for path in args.pdf:
        doc = extract_pdf(path, title=Path(path).stem)
        print(f"{Path(path).name}: {orjson.dumps(doc.stats).decode()}", file=sys.stderr)
        if out_dir:
            stem = Path(path).stem
            (out_dir / f"{stem}.json").write_bytes(orjson.dumps(doc, option=orjson.OPT_INDENT_2))
            (out_dir / f"{stem}.txt").write_text(render_text(doc), encoding="utf-8")
    return 0


def render_text(doc) -> str:
    """Human-readable dump for review: one block per paragraph, with its page and kind."""
    lines = []
    for b in doc.blocks:
        head = f"[p{b.page_start}{'-' + str(b.page_end) if b.page_end != b.page_start else ''} {b.kind}"
        if b.level:
            head += f" h{b.level}"
        if b.label:
            head += f" #{b.label}"
        head += f" {b.lang}/{b.direction} ✓{b.verified_words}/{b.total_words}]"
        lines.append(head)
        lines.append(b.text)
        for a in b.annotations:
            lines.append(f"    ↳ {a.kind} {b.text[a.start:a.end]!r} {a.data or ''}")
        lines.append("")
    return "\n".join(lines)


def _cmd_fontbank(args: argparse.Namespace) -> int:
    from .config import settings
    from .extract.fontbank import FontBank, collect_subsets

    bank = FontBank(args.bank or settings().fontbank_dir)
    if args.action == "list":
        for e in bank.entries:
            print(f"{e.file:45} glyphs={e.fingerprint['num_glyphs']:6} cmap={e.cmap_size:4} "
                  f"gsub={'yes' if e.gsub_md5 else 'no '} source={e.source}")
        return 0
    if args.action == "lexicon":
        from fontTools.ttLib import TTFont

        from .extract.lexicon import build, read_words

        words = read_words(Path(w) for w in args.words)
        print(f"{len(words)} distinct words", file=sys.stderr)
        for e in bank.entries:
            cmap = TTFont(bank.path(e), lazy=True).getBestCmap() or {}
            if sum(0x0621 <= cp <= 0x06FF for cp in cmap) < 30:
                continue  # not an Arabic-script text font we can shape Urdu with
            out = bank.path(e).with_suffix(".lexicon.tsv")
            stats = build(bank.path(e), words, out)
            if stats["unshapeable"] > stats["words"] / 2:
                out.unlink()  # this font cannot shape the word list (wrong script coverage)
                print(f"skipped {e.file}: cannot shape {stats['unshapeable']} of {stats['words']} words")
                continue
            print(f"LEXICON {e.file}: {stats}")
        return 0
    subsets = collect_subsets(args.pdf)
    print(f"{len(subsets)} embedded font subset(s) in {len(args.pdf)} PDF(s)", file=sys.stderr)
    if args.action == "add":
        for path in args.font:
            entry, why = bank.add_font_file(Path(path), [tt for _, tt in subsets])
            print(f"{'ADDED   ' if entry else 'REJECTED'} {Path(path).name}: {why}")
    elif args.action == "harvest":
        for e in bank.harvest(subsets):
            print(f"RECONSTRUCTED {e.file}: cmap={e.cmap_size} from corpus subsets")
        for file, sibling, n in bank.borrow_letters():
            print(f"COMPLETED {file}: {n} letters from {sibling}")
    return 0


def _cmd_migrate(_args: argparse.Namespace) -> int:
    from .storage.db import migrate

    applied = migrate()
    print("applied:", ", ".join(applied) or "nothing (up to date)")
    return 0


def _cmd_ingest_local(args: argparse.Namespace) -> int:
    from .ingest.local import ingest_folder

    n = ingest_folder(Path(args.folder))
    print(f"queued {n} new file(s)")
    return 0


def _cmd_ingest_drive(args: argparse.Namespace) -> int:
    from .ingest.drive import sync_folder

    n = sync_folder(args.folder_id)
    print(f"queued {n} new or changed file(s)")
    return 0


def _cmd_reextract(args: argparse.Namespace) -> int:
    """Queue every known file again, e.g. after an extractor upgrade. Readers keep seeing the
    current extraction until the new one replaces it."""
    from . import __version__
    from .storage import repository as repo
    from .storage.db import pool

    with pool().connection() as conn:
        rows = conn.execute(
            """SELECT f.id FROM source_files f
                 LEFT JOIN documents d ON d.source_file_id = f.id AND d.is_current
                WHERE %(all)s OR d.id IS NULL OR d.extractor_version <> %(v)s""",
            {"all": args.all, "v": __version__},
        ).fetchall()
        n = sum(repo.enqueue_extract(conn, r["id"]) for r in rows)
        conn.commit()
    print(f"queued {n} file(s) for re-extraction with extractor {__version__}")
    return 0


def _cmd_passages(_args: argparse.Namespace) -> int:
    from .storage import repository as repo
    from .storage.db import connect

    with connect() as conn:
        for book, n in repo.rebuild_passages(conn).items():
            print(f"{n:5} passages  {book}")
    return 0


def _cmd_books(args: argparse.Namespace) -> int:
    from .storage import repository as repo
    from .storage.db import connect

    values = {k: v for k in ("title_ur", "title_ar", "title_roman", "author")
              if (v := getattr(args, k)) is not None}
    if values and args.id is None:
        print("give the book's id to change it: almaktab books <id> --title-ur ...", file=sys.stderr)
        return 2
    with connect() as conn:
        if values and not repo.set_work_titles(conn, args.id, values):
            print(f"no book {args.id}", file=sys.stderr)
            return 1
        for w in repo.list_works(conn):
            if args.id in (None, w["id"]):
                print(f"{w['id']:4}  {w['title']}  ({w['page_count']} pages)")
                for k in ("title_ur", "title_ar", "title_roman", "author"):
                    print(f"        {k:12} {w[k] or '-'}")
    return 0


def _cmd_worker(args: argparse.Namespace) -> int:
    from .worker import run

    run(concurrency=args.concurrency, once=args.once)
    return 0


def _cmd_api(args: argparse.Namespace) -> int:
    import uvicorn

    uvicorn.run("almaktab.api:app", host=args.host, port=args.port, workers=args.workers)
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="almaktab")
    sub = p.add_subparsers(dest="cmd", required=True)

    e = sub.add_parser("extract", help="extract PDFs to JSON/text without touching the database")
    e.add_argument("pdf", nargs="+")
    e.add_argument("--out", help="directory for <name>.json and <name>.txt")
    e.set_defaults(fn=_cmd_extract)

    fb = sub.add_parser("fontbank", help="manage shaping-capable copies of the PDFs' fonts")
    fb.add_argument("action", choices=["list", "add", "harvest", "lexicon"])
    fb.add_argument("--words", nargs="*", default=[], help="word lists, one word per line (lexicon)")
    fb.add_argument("--font", nargs="*", default=[], help="full font files to add (add)")
    fb.add_argument("--pdf", nargs="*", default=[], help="PDFs whose embedded subsets to use")
    fb.add_argument("--bank", help="bank directory (default: ALMAKTAB_FONTBANK_DIR)")
    fb.set_defaults(fn=_cmd_fontbank)

    sub.add_parser("migrate", help="apply database migrations").set_defaults(fn=_cmd_migrate)

    il = sub.add_parser("ingest-local", help="register PDFs from a local folder and queue extraction")
    il.add_argument("folder")
    il.set_defaults(fn=_cmd_ingest_local)

    idr = sub.add_parser("ingest-drive", help="sync a Google Drive folder and queue new/changed PDFs")
    idr.add_argument("folder_id")
    idr.set_defaults(fn=_cmd_ingest_drive)

    rx = sub.add_parser("reextract", help="queue files whose extraction is older than this extractor")
    rx.add_argument("--all", action="store_true", help="queue every file regardless of version")
    rx.set_defaults(fn=_cmd_reextract)

    sub.add_parser("passages", help="rebuild the search passages from the stored text").set_defaults(fn=_cmd_passages)

    bk = sub.add_parser("books", help="list the books, or set one book's titles and author")
    bk.add_argument("id", type=int, nargs="?")
    for name in ("title-ur", "title-ar", "title-roman", "author"):
        bk.add_argument(f"--{name}")
    bk.set_defaults(fn=_cmd_books)

    w = sub.add_parser("worker", help="run extraction workers")
    w.add_argument("--concurrency", type=int, default=0, help="processes (0 = CPU count)")
    w.add_argument("--once", action="store_true", help="drain the queue then exit")
    w.set_defaults(fn=_cmd_worker)

    a = sub.add_parser("api", help="serve the HTTP API")
    a.add_argument("--host", default="0.0.0.0")
    a.add_argument("--port", type=int, default=8000)
    a.add_argument("--workers", type=int, default=1)
    a.set_defaults(fn=_cmd_api)

    args = p.parse_args(argv)
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
