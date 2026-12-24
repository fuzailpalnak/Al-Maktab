"""Glyph accounting: every glyph a PDF draws ends up in exactly one bucket.

A verification ratio only speaks for the words it checked. The ledger speaks for the page: a
glyph is either in the output, or was set aside for a stated reason. Reasons are either *not
text* (page furniture, overdrawn duplicates, justification) or *loss* (text we could not
represent). Pages that lose text are listed, so a book can never again lose 40% of its pages
while reporting 99.95% verified.
"""

from __future__ import annotations

from collections import Counter, defaultdict

# Not text: dropping these loses nothing a reader sees as content.
NOT_TEXT = (
    "artifact",       # outside the structure tree of a tagged PDF (running heads, page numbers)
    "furniture",      # untagged PDFs: repeated heads/feet and page numbers, filtered by position
    "duplicate",      # the same glyph drawn again in place (outline/shadow effects)
    "justification",  # tatweel/kashida drawn to justify a line
    "invisible",      # zero-width unmapped glyphs, spaces drawn under another glyph
)
# Emitted into the text.
KEPT = ("emitted", "space")
# Loss: content that is drawn but not (correctly) represented in the text.
LOSS = (
    "dropped",        # outside the structure tree, but not page furniture (completeness.py)
    "rotated",        # text not drawn left-to-right horizontally: not supported yet
    "undecodable",    # emitted as U+FFFD: no ToUnicode and the font cannot name the glyph
    "unidentified",   # a glyph with width the font cannot name; emitted as a space
    "symbol",         # private-use code point (symbol fonts): emitted, unreadable without the font
    "unplaced",       # a mark with no line to sit on
)
BUCKETS = NOT_TEXT + KEPT + LOSS

PARTIAL_LOSS = 0.02  # a page losing more than this share of its text glyphs is listed
LOST_PAGE = 0.5      # ... more than this, the page counts as lost


class Ledger:
    def __init__(self) -> None:
        self.pages: dict[int, Counter[str]] = defaultdict(Counter)
        self.drawn: Counter[int] = Counter()
        # For completeness.py:
        self.boxes: dict[int, list[tuple]] = defaultdict(list)  # every visible glyph's box
        self.artifacts: list[tuple[int, str, float]] = []  # (page, text, baseline) filed "artifact"
        self.hidden: set[int] = set()  # pages with invisible text: usually another program's OCR

    def draw(self, page: int, n: int = 1) -> None:
        self.drawn[page] += n

    def add(self, page: int, bucket: str, n: int = 1) -> None:
        assert bucket in BUCKETS, bucket
        self.pages[page][bucket] += n

    def refile(self, page: int, old: str, new: str, n: int) -> None:
        self.pages[page][old] -= n
        self.pages[page][new] += n

    def move(self, counts: Counter[tuple[int, str]], to: str) -> None:
        """Re-file glyphs already counted (e.g. a block later recognised as page furniture)."""
        for (page, bucket), n in counts.items():
            self.refile(page, bucket, to, n)

    def unbalanced(self) -> dict[int, tuple[int, int]]:
        """Pages whose buckets do not add up to the glyphs drawn: {page: (drawn, filed)}."""
        out = {}
        for p in set(self.drawn) | set(self.pages):
            filed = sum(self.pages[p].values())
            if filed != self.drawn[p]:
                out[p] = (self.drawn[p], filed)
        return out

    def summary(self, page_count: int, image_only: list[int] | None = None,
                unread: list[dict] | None = None) -> dict:
        """`unread`: pages with ink nothing explains (completeness.py). One without any text is lost."""
        ink = {u["page"]: u for u in unread or ()}
        totals: Counter[str] = Counter()
        partial, lost, no_text = [], [], []
        for p in range(1, page_count + 1):
            c = self.pages.get(p, Counter())
            totals.update(c)
            text = sum(c[b] for b in KEPT + LOSS)
            loss = sum(c[b] for b in LOSS)
            if text == 0:
                no_text.append(p)
                if p in ink:
                    lost.append({"page": p, "text_glyphs": 0, "cause": ink[p]["cause"]})
            elif loss > PARTIAL_LOSS * text:
                entry = {"page": p, "text_glyphs": text, **{b: c[b] for b in LOSS if c[b]}}
                (lost if loss > LOST_PAGE * text else partial).append(entry)
        text = sum(totals[b] for b in KEPT + LOSS)
        loss = sum(totals[b] for b in LOSS)
        return {
            "glyphs": {"drawn": sum(self.drawn.values()), **{b: totals[b] for b in BUCKETS if totals[b]}},
            "coverage": round(1 - loss / text, 4) if text else None,
            "pages_lost": lost,
            "pages_partial": partial[:100],
            "pages_partial_count": len(partial),
            "pages_without_text": no_text,
            "pages_image_only": image_only or [],
        }
