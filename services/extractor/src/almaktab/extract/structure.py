"""Is the structure we found plausible?

Verification and the ledger speak for the text only: a book whose body lines were all taken for
titles has perfect text and a useless table of contents. No single number proves a structure
right, so this looks for what a book cannot be (a third of its text in titles, most sections
empty) and compares titles with any second record of them the PDF holds: its bookmarks, or its
printed contents page. It changes nothing; it only reports.
"""

from __future__ import annotations

import re
from collections import defaultdict
from itertools import pairwise

from .model import Block
from .symbols import without_symbols
from .text import to_search

# Measured on the 14 tagged books, read with their tags and again with the tags hidden, which
# made body lines into titles in 7 of them. Sound: at most 0.10 and 0.12. Broken: at least 0.27
# and 0.44.
TITLE_TEXT = 0.18     # share of the text outside footnotes that is titles
EMPTY_SECTIONS = 0.3  # share of titles followed at once by one of the same or a higher rank
MIN_TITLES = 8        # fewer say nothing about shares
LONG_BOOK = 20        # pages; a book this long has titles
MATCHED = 0.9         # share of bookmarks or contents lines that should be among the titles
CONTENTS_LINES = 5    # lines ending in a page number that make a page a contents page

_BULLET = re.compile(r"^[•❄▪●○■◆]\s*\S")
_NUMBERED = re.compile(r"^([0-9٠-٩۰-۹]{1,3})\s*[.\-۔)]")
_ENTRY_PAGE = re.compile(r"[0-9٠-٩۰-۹]{1,4}$")
_LEADER = " \t\n\u00a0.…_·ـ-"  # what stands between a title and its page number


def _key(title: str) -> str:
    """A title's letters only, folded as for search. Numbering, bullets and honorifics differ
    between records: Word writes a symbol-font ﷺ as "(" in its bookmarks."""
    return "".join(c for c in to_search(without_symbols(title)) if c.isalpha())


def check_structure(blocks: list[Block], page_count: int, bookmarks: list[tuple[str, int]]) -> dict:
    """`bookmarks`: (title, page) of the PDF's outline."""
    out = {
        **_titles(blocks, page_count),
        **_footnotes(blocks),
        "bulleted_paragraphs": sorted({b.page_start for b in blocks
                                       if b.kind == "paragraph" and _BULLET.match(b.text)}),
    }
    titles = [(_key(b.text), b.page_start) for b in blocks if b.kind == "heading"]
    if bookmarks:
        out["bookmarks"] = _compare([(t, p) for t, p in bookmarks if _key(t)], titles)
    contents = contents_entries(blocks)
    if contents:
        # printed page numbers need not be the PDF's, so these are compared by title alone
        out["contents_page"] = _compare([(t, None) for t in contents], titles)
    return out


def _titles(blocks: list[Block], page_count: int) -> dict:
    body = [b for b in blocks if b.kind != "footnote"]
    heads = [b for b in body if b.kind == "heading"]
    text = sum(len(b.text) for b in body)
    empty = sum(a.kind == b.kind == "heading" and (b.level or 1) <= (a.level or 1) for a, b in pairwise(body))
    skips = [b.page_start for a, b in pairwise(heads) if (b.level or 1) > (a.level or 1) + 1]
    return {
        "title_text": round(sum(len(b.text) for b in heads) / text, 3) if text else 0.0,
        "empty_sections": round(empty / len(heads), 3) if heads else 0.0,
        "titles": len(heads),
        "untitled": not heads and page_count >= LONG_BOOK,
        "level_skips": skips,
        "title_number_gaps": _number_gaps(heads),
    }


def _number_gaps(heads: list[Block]) -> list[dict]:
    """Numbered titles of one rank count up, or start over: 8 followed by 10 means 9 was missed."""
    last: dict[int, int] = {}
    gaps = []
    for b in heads:
        level = b.level or 1
        for deeper in [k for k in last if k > level]:
            del last[deeper]
        if m := _NUMBERED.match(b.text):
            n = int(m[1])
            if level in last and n > last[level] + 1:
                gaps.append({"page": b.page_start, "after": last[level], "next": n})
            last[level] = n
    return gaps


def _footnotes(blocks: list[Block]) -> dict:
    """Markers without a note, notes without a marker, and numbers missing from a page's notes."""
    unlinked, pointed = [], set()
    for b in blocks:
        for a in b.annotations:
            if a.kind != "footnote_ref" or b.kind == "footnote":
                continue
            if "block" in a.data:
                pointed.add(a.data["block"])
            else:
                unlinked.append({"page": b.page_end, "label": a.data.get("label", "")})
    orphans = []
    numbers: dict[int, list[int]] = defaultdict(list)
    for b in blocks:
        if b.kind != "footnote":
            continue
        if b.ordinal not in pointed:
            orphans.append({"page": b.page_start, "label": b.label or ""})
        if b.label and b.label.isdecimal():
            numbers[b.page_start].append(int(b.label))
    gaps = [{"page": p, "after": x, "next": y} for p, ns in sorted(numbers.items())
            for x, y in pairwise(ns) if y > x + 1]
    return {"markers_without_note": unlinked, "notes_without_marker": orphans, "note_number_gaps": gaps}


def contents_entries(blocks: list[Block]) -> list[str]:
    """Titles listed on the book's contents pages: pages near the front or the back with several
    lines that end in page numbers, in rising order."""
    pages: dict[int, list[tuple[str, int]]] = defaultdict(list)
    for b in blocks:
        m = _ENTRY_PAGE.search(b.text[-5:]) if b.kind != "footnote" and len(b.text) <= 160 else None
        if m is None:
            continue
        before = b.text[: len(b.text) - len(m[0])]
        title = before.rstrip(_LEADER)
        if title != before and any(c.isalpha() for c in title):
            pages[b.page_start].append((title, int(m[0])))
    out: list[str] = []
    for _, entries in sorted(pages.items()):
        rising = all(x <= y for (_, x), (_, y) in pairwise(entries))
        if len(entries) >= CONTENTS_LINES and rising:
            out.extend(t for t, _ in entries)
    return out


def _compare(record: list[tuple[str, int | None]], titles: list[tuple[str, int]]) -> dict:
    missing = []
    for text, page in record:
        key = _key(text)
        if not any(key and t and (key in t or t in key) and (page is None or abs(p - page) <= 1)
                   for t, p in titles):
            missing.append({"title": text[:120], **({"page": page} if page is not None else {})})
    return {"entries": len(record), "missing": missing}


def structure_reasons(s: dict) -> list[str]:
    """What of this a person should look at."""
    out = []
    many = s["titles"] >= MIN_TITLES
    if many and (s["title_text"] > TITLE_TEXT or s["empty_sections"] > EMPTY_SECTIONS):
        out.append(f"titles are implausible: {s['titles']} of them hold {s['title_text']:.0%} of the text, "
                   f"{s['empty_sections']:.0%} have no text below")
    if s["untitled"]:
        out.append("no titles found")
    if s["level_skips"]:
        out.append(f"{len(s['level_skips'])} title(s) skip a level")
    if s["title_number_gaps"]:
        out.append(f"numbers missing between titles in {len(s['title_number_gaps'])} place(s)")
    if s["markers_without_note"]:
        out.append(f"{len(s['markers_without_note'])} footnote marker(s) without a note")
    if s["notes_without_marker"]:
        out.append(f"{len(s['notes_without_marker'])} footnote(s) without a marker")
    if s["note_number_gaps"]:
        out.append(f"footnote numbers missing on {len(s['note_number_gaps'])} page(s)")
    if s["bulleted_paragraphs"]:
        out.append(f"bulleted lines not read as lists on {len(s['bulleted_paragraphs'])} page(s)")
    for record, name in (("bookmarks", "PDF bookmarks"), ("contents_page", "contents-page lines")):
        r = s.get(record)
        if r and r["entries"] and len(r["missing"]) > (1 - MATCHED) * r["entries"]:
            out.append(f"{len(r['missing'])} of {r['entries']} {name} are not among the titles")
    return out
