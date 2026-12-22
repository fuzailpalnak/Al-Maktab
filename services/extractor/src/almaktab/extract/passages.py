"""Passages: the unit Arabic search works on.

The books print an ayah, hadith or saying as several short lines, each its own block, with its
reference often on a line of its own. A search over blocks misses words on neighbouring lines and
loses the reference. A passage joins those lines again:

- consecutive Arabic blocks of one section, up to a heading or an Urdu/Roman block (translation);
- a passage ends where its reference is printed; a line that is only a reference stays with the
  text above it. A Quran reference ends it only if a new text clearly begins after it, because
  an ayah is often quoted in the middle of a hadith;
- footnotes do not interrupt a passage: they are attached through the markers in its text. Each
  Arabic footnote is also a passage of its own, so its text can be found.

Built from stored blocks alone, so passages can be rebuilt without reading the PDFs again.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

from .model import Block
from .references import SIGLA, Reference, find_references
from .text import to_search

SOFT_LIMIT = 2000  # characters: past this, end the passage at the next finished sentence
HARD_LIMIT = 4000

# How a new text begins (folded). Only consulted after a Quran reference.
_OPENING = re.compile(r"(?:و )?و?(?:قال (?:تعالي|الله|رسول|النبي|صلي الله|.{2,40} رحمه الله)|عن )")
_SENTENCE_END = re.compile(r"[.؟!:»﴾\])]\s*$")
_SIGLA_ONLY = re.compile(rf"\((?:\s*(?:{'|'.join(SIGLA)})\s*)+\)")


@dataclass(slots=True)
class Passage:
    ordinal: int
    kind: str  # text | footnote
    section: int
    page_start: int
    page_end: int
    blocks: list[int]
    footnotes: list[int]  # block ordinals of the footnotes its markers point to
    text: str  # display text, one line per block
    text_search: str  # folded, without references and footnote markers
    refs_search: str  # folded text of the references
    references: list[Reference] = field(default_factory=list)
    anchor: int | None = None  # footnote: ordinal of the passage that refers to it


def _blank(text: str, spans: Iterable[tuple[int, int]]) -> str:
    for a, b in spans:
        text = text[:a] + " " * (b - a) + text[b:]
    return text


@dataclass(slots=True)
class _Line:
    block: Block
    body: str  # text with footnote markers blanked
    refs: list[Reference]

    @classmethod
    def of(cls, b: Block) -> _Line:
        body = _blank(b.text, [(a.start, a.end) for a in b.annotations if a.kind == "footnote_ref"])
        return cls(b, body, find_references(body))

    def only_reference(self) -> bool:
        """"(حم ت) عن أنس [صحيح الجامع 7422] (صحيح)": a reference and at most a few words on it."""
        if self.body.lstrip()[:1] not in ("[", "("):
            return False
        rest = _SIGLA_ONLY.sub(" ", _blank(self.body, [(r.start, r.end) for r in self.refs]))
        return bool(self.refs) and len(to_search(rest).split()) <= 4

    def ending(self) -> str | None:
        """Kind of the reference that ends this line, if one does."""
        if not self.refs or len(to_search(self.body[self.refs[-1].end:]).split()) > 4:
            return None
        return self.refs[-1].kind


def build_passages(blocks: list[Block]) -> list[Passage]:
    out: list[Passage] = []
    lines: list[_Line] = []

    def flush() -> None:
        if lines:
            p = _make(len(out), "text", lines)
            if p.text_search:  # a lone reference (e.g. under a translation) is not a text
                out.append(p)
            lines.clear()

    for b in blocks:
        if b.kind == "footnote" or b.lang == "und":
            continue
        if b.kind == "heading" or b.lang != "ar":
            flush()
            continue
        line = _Line.of(b)
        if lines and (lines[-1].block.section != b.section or _ends_before(lines, line)):
            flush()
        lines.append(line)
    flush()

    anchor = {f: p.ordinal for p in reversed(out) for f in p.footnotes}
    for b in blocks:
        if b.kind == "footnote" and b.lang == "ar":
            p = _make(len(out), "footnote", [_Line.of(b)])
            p.anchor = anchor.get(b.ordinal)
            out.append(p)
    return out


def _ends_before(lines: list[_Line], line: _Line) -> bool:
    if line.only_reference():
        return False
    # a trailing reference-only line belongs to the text above it, so its kind ends the passage
    ending = lines[-1].ending()
    if ending in ("hadith", "book"):
        return True
    if ending == "quran" and _OPENING.match(to_search(line.body)):
        return True
    size = sum(len(x.block.text) for x in lines)
    return size + len(line.block.text) > HARD_LIMIT or (
        size > SOFT_LIMIT and bool(_SENTENCE_END.search(lines[-1].body)))


def _make(ordinal: int, kind: str, lines: list[_Line]) -> Passage:
    notes: list[int] = []
    for x in lines:
        for a in x.block.annotations:
            if a.kind == "footnote_ref" and (n := a.data.get("block")) is not None and n not in notes:
                notes.append(n)
    body = "\n".join(x.body for x in lines)
    refs = find_references(body)  # over all lines: a long reference may wrap onto the next one
    first, last = lines[0].block, lines[-1].block
    return Passage(
        ordinal=ordinal, kind=kind, section=first.section, page_start=first.page_start,
        page_end=max(last.page_end, first.page_end), blocks=[x.block.ordinal for x in lines],
        footnotes=notes, text="\n".join(x.block.text for x in lines),
        text_search=to_search(_blank(body, [(r.start, r.end) for r in refs])),
        refs_search=to_search(" ".join(r.raw for r in refs)), references=refs,
    )
