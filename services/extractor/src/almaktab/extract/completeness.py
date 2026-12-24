"""Does the text account for everything a page shows?

The ledger counts glyphs, so it cannot see what is not drawn as glyphs: letters drawn as shapes,
titles saved as pictures, scans, form fields. Here the page is rendered and every edge of ink on
it must belong to something known: a glyph the ledger has filed, a rule or box, or a picture.
What is left over is content nobody has read. Nothing is recognised (no OCR): this only says that
something is there, and where.

Pictures are listed on their own, as only a person can tell an ornament from a title. One that
sits at the same place on many pages is decoration.
"""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
import pymupdf

from .ledger import Ledger

EDGE = 60         # grey levels between neighbouring pixels that make an edge (text on paper: 100+)
MIN_EDGES = 40    # unexplained edge pixels at 72 dpi that count: about two small letters
PAGE_SIZED = 0.5  # a picture covering this share of the page is its background, or a scan
TINY = 8.0        # points: smaller pictures are bullets and slivers
COVERED = 0.3     # share of a picture under glyphs: a shadow or panel behind text that was read
LINE_HEIGHT = 60.0  # a picture no taller than this, and at least twice as wide, may be a title

_PAGE_NUMBER = re.compile(r"(?:[\W\d_]*|[\W_]*[ivxlc]+[\W_]*)", re.IGNORECASE)


@dataclass(slots=True)
class PageInk:
    edges: int = 0        # unexplained edge pixels
    cause: str = ""       # "shapes", "page image" or "unknown"
    pictures: list[tuple[float, float, float, float]] = field(default_factory=list)


def page_ink(page: pymupdf.Page, glyph_boxes: list[tuple]) -> PageInk:
    """Ink on the page that no glyph, rule or picture explains, and the pictures on it.
    `glyph_boxes` are those of `get_texttrace`, which ignores the page's rotation; so do we."""
    turned = page.rotation
    if turned:
        page.set_rotation(0)
    try:
        return _page_ink(page, glyph_boxes)
    finally:
        if turned:
            page.set_rotation(turned)


def _page_ink(page: pymupdf.Page, glyph_boxes: list[tuple]) -> PageInk:
    pix = page.get_pixmap(colorspace=pymupdf.csGRAY, alpha=False)
    grey = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.stride)[:, : pix.w].astype(np.int16)
    edges = np.zeros(grey.shape, bool)
    edges[:, 1:] |= np.abs(np.diff(grey, axis=1)) > EDGE
    edges[1:, :] |= np.abs(np.diff(grey, axis=0)) > EDGE

    def explain(x0: float, y0: float, x1: float, y1: float, pad: float = 1.5) -> None:
        edges[max(0, int(y0 - pad)): max(0, int(y1 + pad) + 1),
              max(0, int(x0 - pad)): max(0, int(x1 + pad) + 1)] = False

    for x0, y0, x1, y1 in glyph_boxes:
        # letters and marks reach outside the advance box, in Nastaleeq most of all, and upwards
        side, up = 0.25 * (y1 - y0), 0.4 * (y1 - y0)
        explain(x0 - side, y0 - up, x1 + side, y1 + up)

    curved: list[pymupdf.Rect] = []
    for d in page.get_drawings():
        if any(item[0] == "c" for item in d["items"]):
            curved.append(d["rect"])
            continue
        pad = 1.5 + (d.get("width") or 0) / 2
        for item in d["items"]:
            if item[0] == "re":
                _explain_frame(explain, item[1], pad)
            elif item[0] == "qu":
                _explain_frame(explain, item[1].rect, pad)
            elif item[0] == "l":
                a, b = item[1], item[2]
                if abs(a.x - b.x) < 2 or abs(a.y - b.y) < 2:  # a rule
                    explain(min(a.x, b.x), min(a.y, b.y), max(a.x, b.x), max(a.y, b.y), pad)
                elif len(d["items"]) == 1:  # a pointer from a note to a word; no letter is one stroke
                    steps = int(max(abs(a.x - b.x), abs(a.y - b.y)) / 2) + 1
                    for k in range(steps + 1):
                        x, y = a.x + (b.x - a.x) * k / steps, a.y + (b.y - a.y) * k / steps
                        explain(x, y, x, y, pad)

    out = PageInk()
    area = abs(page.rect) or 1.0
    background = False
    boxes = []
    for info in page.get_image_info():
        r = pymupdf.Rect(info["bbox"]) & page.rect
        if r.is_empty:
            continue
        if abs(r) >= PAGE_SIZED * area:
            background = True  # text baked into it stays unexplained
            continue
        boxes.append(tuple(r))
        explain(*r)
    for r in _joined(boxes):
        if r[2] - r[0] < TINY or r[3] - r[1] < TINY:
            continue
        if _covered(r, glyph_boxes) < COVERED:
            out.pictures.append(tuple(round(v, 1) for v in r))

    left = int(edges.sum())
    if left >= MIN_EDGES:
        out.edges = left
        in_shapes = np.zeros(edges.shape, bool)
        for r in curved:
            in_shapes[max(0, int(r.y0 - 1)): int(r.y1 + 2), max(0, int(r.x0 - 1)): int(r.x1 + 2)] = True
        if (edges & in_shapes).sum() > 0.5 * left:
            out.cause = "shapes"
        else:
            out.cause = "page image" if background else "unknown"
    return out


def _explain_frame(explain, r: pymupdf.Rect, pad: float) -> None:
    """The four sides of a box, not what is printed inside it."""
    explain(r.x0, r.y0, r.x1, r.y0, pad)
    explain(r.x0, r.y1, r.x1, r.y1, pad)
    explain(r.x0, r.y0, r.x0, r.y1, pad)
    explain(r.x1, r.y0, r.x1, r.y1, pad)


def _joined(boxes: list[tuple]) -> list[tuple]:
    """Pictures side by side on one line are one: Word saves a decorated title piece by piece."""
    out: list[list[float]] = []
    for b in sorted(boxes):
        for o in out:
            height = min(b[3] - b[1], o[3] - o[1])
            if min(b[3], o[3]) - max(b[1], o[1]) > 0.5 * height and b[0] - o[2] < height:
                o[:] = min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3])
                break
        else:
            out.append(list(b))
    return [tuple(o) for o in out]


def _covered(r: tuple, glyph_boxes: list[tuple]) -> float:
    total = 0.0
    for x0, y0, x1, y1 in glyph_boxes:
        w, h = min(r[2], x1) - max(r[0], x0), min(r[3], y1) - max(r[1], y0)
        if w > 0 and h > 0:
            total += w * h
    return total / ((r[2] - r[0]) * (r[3] - r[1]))


def may_be_title(r: tuple) -> bool:
    return r[3] - r[1] <= LINE_HEIGHT and r[2] - r[0] >= 2 * (r[3] - r[1])


def _repeats(pages: int) -> float:
    return max(3, 0.2 * pages)


def check_pages(doc: pymupdf.Document, ledger: Ledger) -> dict:
    """The document's unexplained ink and pictures, for its statistics."""
    unread: list[dict] = []
    pictures: dict[int, list[tuple]] = {}
    for page in doc:
        n = page.number + 1
        ink = page_ink(page, ledger.boxes.get(n, []))
        if ink.edges:
            unread.append({"page": n, "cause": ink.cause, "edges": ink.edges})
        if ink.pictures:
            pictures[n] = ink.pictures
    places: dict[tuple, set[int]] = defaultdict(set)
    where = lambda r: tuple(round(v / 4) for v in r)
    for n, rs in pictures.items():
        for r in rs:
            places[where(r)].add(n)
    listed = []
    for n, rs in pictures.items():
        rs = [r for r in rs if len(places[where(r)]) < _repeats(len(doc))]
        if rs:
            listed.append({"page": n, "pictures": len(rs), "may_be_titles": sum(map(may_be_title, rs))})
    return {"pages_unread_ink": unread, "pages_with_pictures": listed,
            "pages_hidden_text": sorted(ledger.hidden)}


def file_dropped_text(ledger: Ledger, page_count: int, titles: set[str]) -> int:
    """Text outside the structure tree is page furniture only if it looks the part: a page number,
    a line repeated on many pages, or a running title of the book. Anything else was dropped, and
    is re-filed as a loss. Returns the number of glyphs."""
    lines: dict[tuple[int, int], list] = defaultdict(list)
    for page, text, y in ledger.artifacts:
        lines[(page, round(y / 3))].append(text)
    letters = lambda t: "".join(c for c in t if c.isalpha())
    seen: dict[str, set[int]] = defaultdict(set)
    for (page, _), parts in lines.items():
        seen[letters("".join(parts))].add(page)
    moved = 0
    for (page, _), parts in lines.items():
        text = "".join(parts)
        key = letters(text)
        if _PAGE_NUMBER.fullmatch(text) or len(seen[key]) >= _repeats(page_count):
            continue
        if any(key in t or key[::-1] in t for t in titles):  # drawn right to left: letters reversed
            continue
        ledger.refile(page, "artifact", "dropped", len(parts))
        moved += len(parts)
    return moved
