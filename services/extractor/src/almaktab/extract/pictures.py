"""Titles saved as pictures whose words the PDF states.

Word draws text with an effect (outline, shadow, a condensed face it may not embed) as small pictures,
one or more to a word. Word 2010 also writes what each stands for in the structure tree, as the
element's ActualText; MuPDF finds the picture there but does not pass the text on. Nothing is
recognised (no OCR): a picture without ActualText (Word 2019 leaves it out) stays unread, and is
reported by completeness.py.
"""

from __future__ import annotations

import re

import pymupdf

from .model import Glyph

FONT = "picture"
LINE = 1.22     # height of a line of type to its size, and
DESCENT = 0.21  # the share of the size below the baseline, for the usual Latin faces

_KID = re.compile(r"<<.*?>>|\d+ 0 R|\d+")


class Tree:
    """The document's structure elements, reached by their place among their siblings."""

    def __init__(self, doc: pymupdf.Document):
        self.doc = doc
        self._kids: dict[int, list[str]] = {}
        kind, ref = doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")
        self.root = int(ref.split()[0]) if kind == "xref" else 0

    def kids(self, xref: int) -> list[str]:
        if not xref:
            return []  # an element MuPDF reports that is not where it says
        if xref not in self._kids:
            kind, value = self.doc.xref_get_key(xref, "K")
            if kind == "xref" and (listed := self.doc.xref_object(int(value.split()[0]), compressed=True)).startswith("["):
                value = listed
            self._kids[xref] = _KID.findall(value) if kind != "null" else []
        return self._kids[xref]

    def child(self, xref: int, index: int, role: str | None = None) -> int:
        """The element at `index`, or 0 if there is none (or not one of that role)."""
        kids = self.kids(xref)
        if not xref or not 0 <= index < len(kids) or not kids[index].endswith(" R"):
            return 0
        kid = int(kids[index].split()[0])
        return kid if role is None or self.doc.xref_get_key(kid, "S")[1].lstrip("/") == role else 0

    def text(self, xref: int) -> str:
        kind, value = self.doc.xref_get_key(xref, "ActualText") if xref else ("null", "")
        return value if kind == "string" else ""


def picture_words(blocks: list[dict], tree: Tree) -> list[tuple[tuple[dict, ...], str, tuple]]:
    """[(structure path, text, (x0, y0, x1, y1))] of a page's pictures that have a text, from
    MuPDF's structured output with images."""
    found = []

    def walk(element: dict, xref: int, path: tuple[dict, ...]) -> None:
        children = [b for b in element.get("blocks", ()) if b["type"] == 2]
        elements = {b.get("index", 0): tree.child(xref, b.get("index", 0), b.get("raw")) for b in children}
        texts = {i: tree.text(x) for i, x in elements.items()}
        blank = {i for i in range(len(tree.kids(xref))) if i not in elements
                 and (t := tree.text(tree.child(xref, i))) and t.isspace()}  # a space, drawn as nothing
        for n, b in enumerate(children):
            i = b.get("index", 0)
            boxes = [c["bbox"] for c in b.get("blocks", ()) if c["type"] == 1]
            drawn = any(ch["c"].strip() for c in b.get("blocks", ()) if c["type"] == 0
                        for line in c["lines"] for s in line["spans"] for ch in s["chars"])
            if not boxes or drawn or not texts[i].strip():
                walk(b, elements[i], (*path, b))
                continue
            text = texts[i]
            if i - 1 in blank and (n == 0 or children[n - 1].get("index", 0) != i - 2 or i - 2 not in pictured):
                text = " " + text
            if i + 1 in blank:
                text += " "
            pictured.add(i)
            x0, y0 = min(r[0] for r in boxes), min(r[1] for r in boxes)
            x1, y1 = max(r[2] for r in boxes), max(r[3] for r in boxes)
            # Each picture has a margin that reaches over its neighbour
            after = [r[0] for c in children[n + 1:n + 2] for r in _boxes(c) if r[1] < y1 and r[3] > y0]
            x1 = min([x1, *(x for x in after if x > x0)])
            found.append(((*path, b), text, (x0, y0, x1, y1)))
        pictured.clear()

    pictured: set[int] = set()
    for b in blocks:
        if b["type"] == 2:
            walk(b, tree.child(tree.root, b.get("index", 0), b.get("raw")), (b,))
    return found


def _boxes(element: dict) -> list[tuple]:
    return [c["bbox"] for c in element.get("blocks", ()) if c["type"] in (0, 1) and c["bbox"][0] < c["bbox"][2]]


def as_glyphs(text: str, box: tuple, page: int, seq: int) -> list[Glyph]:
    """The letters of a picture, spread evenly over it."""
    x0, y0, x1, y1 = box
    size = (y1 - y0) / LINE
    step = (x1 - x0) / len(text)
    return [Glyph(text=c, gid=-1, font=FONT, size=size, x0=x0 + n * step, x1=x0 + (n + 1) * step, y0=y0, y1=y1,
                  baseline=y1 - DESCENT * size, page=page, seq=seq + n, hint=c, ox=x0 + n * step)
            for n, c in enumerate(text)]
