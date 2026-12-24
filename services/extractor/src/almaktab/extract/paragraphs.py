"""Paragraphs of untagged PDFs.

Without structure tags all MuPDF offers is one block for nearly every printed line, so a six-line
translation became six paragraphs: hard to read, and a phrase that runs over a line end could not
be found. We undo what the typesetter did: a line was broken because the next word did not fit.
If the first word of the next line would have fitted, the author ended the line (the clauses of a
hadith, the lines of a verse), and it stays a paragraph of its own.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from statistics import median

from .fonts import FontRegistry
from .headings import LINE_GAP, style_of
from .layout import block_direction, build_lines
from .model import Glyph

EDGE = 0.5     # of the type size: lines whose edges differ by less end at the same margin
COMMON = 6     # lines that must end at one place before it counts as a margin of the book

_ITEM = re.compile(r"^[(\[]?(?:[0-9٠-٩۰-۹]{1,3}|[a-zA-Z])\s*[.\-۔)\]]|^[•❄▪*]")


class _Line:
    """One printed line."""

    __slots__ = ("end", "glyphs", "key", "page", "rtl", "start", "word", "x0", "x1", "y")

    def __init__(self, key: tuple, glyphs: list[Glyph], fonts: FontRegistry):
        ink = [g for g in glyphs if g.text.strip() and g.note != "dot"]
        self.key, self.glyphs = key, glyphs
        self.page = ink[0].page
        self.y = median(g.baseline for g in ink)
        self.x0, self.x1 = min(g.x0 for g in ink), max(g.x1 for g in ink)
        self.rtl = block_direction(glyphs) == "rtl"
        row = sorted((g for g in glyphs if g.note != "dot"), key=lambda g: -g.x1 if self.rtl else g.x0)
        words: list[list[Glyph]] = [[]]
        for g in row:
            if g.text.strip():
                words[-1].append(g)
            elif words[-1]:
                words.append([])
        words = [w for w in words if any(c.isalnum() for g in w for c in g.text)] or [ink]
        self.word = max(g.x1 for g in words[0]) - min(g.x0 for g in words[0])
        # A line may begin in one type and end in another (a hadith and its reference).
        self.start, self.end = style_of(words[0], fonts), style_of(words[-1], fonts)

    def text(self) -> str:
        row = sorted((g for g in self.glyphs if g.note != "dot"), key=lambda g: -g.x1 if self.rtl else g.x0)
        return "".join(g.text for g in row).strip()

    def prose(self) -> bool:
        """Urdu or Roman Urdu, as opposed to quoted Arabic."""
        return self.end is not None and self.end.script != "arabic"

    def far_edge(self) -> float:
        return self.x0 if self.rtl else self.x1


def split_lines(grouped: dict[tuple, list[Glyph]], meta: dict, fonts: FontRegistry) -> None:
    """Take MuPDF's blocks apart into printed lines: it also puts a title and the line under it, or
    the clauses of a hadith, in one block. Changes `grouped` and `meta`."""
    for key in list(grouped):
        glyphs = grouped[key]
        if len({g.page for g in glyphs}) > 1:
            continue
        lines, attached = build_lines(glyphs, fonts.mark_component, fonts.unshaped)
        if len(lines) < 2:
            continue
        parts = []
        placed: set[int] = set()
        for ln in lines:
            part = [g for b in ln.glyphs for g in (b, *(m for _, m in attached.get(id(b), ())))]
            placed.update(map(id, part))
            parts.append(sorted(part, key=lambda g: g.seq))
        parts[0].extend(g for g in glyphs if id(g) not in placed)
        about = meta.pop(key)
        del grouped[key]
        for n, part in enumerate(parts):
            grouped[(*key, n)] = part
            meta[(*key, n)] = about


def join_wrapped_lines(grouped: dict[tuple, list[Glyph]], fonts: FontRegistry) -> set[tuple]:
    """Join blocks that are lines of one paragraph. Changes `grouped`; returns the keys merged away."""
    lines = [_Line(key, glyphs, fonts) for key, glyphs in sorted(grouped.items(), key=lambda kv: kv[0])
             if any(g.text.strip() and g.note != "dot" for g in glyphs)]
    ends: dict[tuple[bool, bool], Counter[int]] = defaultdict(Counter)  # by direction, and prose or not
    for ln in lines:
        ends[ln.rtl, ln.prose()][round(ln.far_edge())] += 1

    def is_margin(x: int, counts: Counter[int], prose: bool) -> bool:
        """Many lines end here and few just beside it: the edge of justified text. Among clauses
        a few end at one place by chance, so for Arabic it takes a good share of the book."""
        here = counts[x - 1] + counts[x] + counts[x + 1]
        if not prose and here < 0.2 * counts.total():
            return False
        around = sum(counts[x + d] for d in range(-13, 14)) - here
        return here >= COMMON and here >= around / 2

    margins = {kind: [x for x in list(c) if is_margin(x, c, kind[1])] for kind, c in ends.items()}

    def book_margin(ln: _Line) -> float | None:
        """The book's own text edge that this line reaches or stops short of."""
        end = ln.far_edge()
        beyond = [x for x in margins[ln.rtl, ln.prose()] if (x <= end + 1.5 if ln.rtl else x >= end - 1.5)]
        return (max(beyond) if ln.rtl else min(beyond)) if beyond else None

    def follows(a: _Line, b: _Line) -> bool:
        if a.end is None or b.start is None or a.page != b.page or a.rtl != b.rtl:
            return False
        size = a.end.size
        near = a.x1 - b.x1 if a.rtl else b.x0 - a.x0
        return (a.end.script == b.start.script and a.end.color == b.start.color
                and abs(size - b.start.size) <= 0.05 * size and 0.5 * size < b.y - a.y <= LINE_GAP * size
                and abs(near) <= EDGE * size + 1 and not _ITEM.match(b.text()))

    gone: set[tuple] = set()
    run: list[_Line] = []

    def close() -> None:
        """Join within a run of lines that share a starting edge."""
        if len(run) < 2:
            return
        size, rtl = run[0].end.size, run[0].rtl
        reach = [ln.far_edge() for ln in run]
        widest = min(reach) if rtl else max(reach)
        # Arabic is quoted clause by clause, so its lines are only taken as wrapped where the text
        # is justified. Urdu and Roman Urdu are prose, which may be set ragged.
        prose = run[0].prose()
        slack = size if prose else 1.5
        full = sum(abs(e - widest) <= slack for e in reach[:-1])
        column = widest if full >= 2 and full >= 0.5 * (len(run) - 1) else None
        into = run[0]
        for ln, nxt, end in zip(run, run[1:], reach, strict=False):
            edge = column if column is not None else book_margin(ln)
            room = nxt.word + 0.15 * size if prose else 1.5
            if edge is not None and abs(end - edge) < room:
                into.glyphs.extend(nxt.glyphs)
                del grouped[nxt.key]
                gone.add(nxt.key)
            else:
                into = nxt

    for ln in lines:
        if run and not follows(run[-1], ln):
            close()
            run = []
        run.append(ln)
    close()
    return gone
