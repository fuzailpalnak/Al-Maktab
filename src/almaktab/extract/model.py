"""Canonical document model produced by the extractor and consumed by storage.

Everything is plain dataclasses so documents serialise cheaply with orjson.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

BlockKind = Literal["heading", "paragraph", "list_item", "table_cell", "footnote", "quote", "caption"]


@dataclass(slots=True)
class Glyph:
    """One drawn glyph. `text` may hold several characters (a ligature)."""

    text: str
    gid: int
    font: str
    size: float
    x0: float
    x1: float
    y0: float
    y1: float
    baseline: float
    superscript: bool = False
    marks: str = ""  # combining marks attached by geometry (Quartz-style PDFs)
    page: int = 0
    seq: int = 0  # content-stream order, used as a tie-breaker
    hint: str = ""  # the PDF's ToUnicode text: where it puts a mark hints at which letter has it
    ox: float = 0.0  # origin x (pen position), for comparing positions with a shaper
    note: str = ""  # accounting: "unidentified" for a glyph emitted as a space only for want of a name
    color: int = 0  # 0xRRGGBB; of the top copy where a drop shadow was removed
    owner: int = -1  # for a letter's dots: `seq` of the letter shape they belong to


@dataclass(slots=True)
class Annotation:
    """A typed range over a block's display text."""

    kind: Literal["footnote_ref", "quran", "quran_ref", "bold"]
    start: int
    end: int
    data: dict = field(default_factory=dict)


@dataclass(slots=True)
class PageBox:
    page: int  # 1-based PDF page index
    x0: float
    y0: float
    x1: float
    y1: float


@dataclass(slots=True)
class Block:
    ordinal: int
    kind: BlockKind
    text: str
    lang: str
    direction: Literal["rtl", "ltr"]
    boxes: list[PageBox]
    level: int | None = None  # heading level
    label: str | None = None  # footnote number / list label
    struct_role: str | None = None
    table: dict | None = None  # {"table": n, "row": r, "col": c}
    annotations: list[Annotation] = field(default_factory=list)
    section: int = 0
    verified_words: int = 0
    total_words: int = 0

    @property
    def page_start(self) -> int:
        return self.boxes[0].page if self.boxes else 0

    @property
    def page_end(self) -> int:
        return self.boxes[-1].page if self.boxes else 0


@dataclass(slots=True)
class Section:
    ordinal: int
    level: int
    title: str
    heading_block: int | None  # ordinal of the heading block
    parent: int | None  # ordinal of parent section
    first_block: int
    last_block: int = -1


@dataclass(slots=True)
class Document:
    sha256: str
    title: str
    page_count: int
    producer: str
    tagged: bool
    blocks: list[Block]
    sections: list[Section]
    page_labels: list[str]
    stats: dict = field(default_factory=dict)
    extractor_version: str = ""
