"""Shaping lexicon: recover words whose PDF ToUnicode lost letters, deterministically.

A PDF stores one ToUnicode entry per glyph, but Nastaleeq fonts reuse a glyph in many words, so
Word sometimes records a glyph that draws کی as just ک. The glyphs themselves are exact, though.
We shape a word list with the font bank's copy of the very same font and index every word by
the glyphs HarfBuzz produces. A word in a PDF whose text does not verify is looked up by its
glyphs, and replaced only if

  * exactly one dictionary word (after folding) produces exactly those glyphs, and
  * the PDF's own letters appear, in order, inside that word: we only fill in what was lost.

No statistics, no guessing: either the glyphs identify the word, or the text is left alone.
"""

from __future__ import annotations

import time
from collections.abc import Iterable
from pathlib import Path

import uharfbuzz as hb

from .text import is_mark, to_search

_URDU = set("ٹڈڑںہےۓیۃگچپژکھ")


def key_of(gids: Iterable[int]) -> str:
    return " ".join(map(str, sorted(gids)))


def shape_gids(font: hb.Font, word: str) -> list[int]:
    buf = hb.Buffer()
    buf.add_str(word)
    buf.direction = "rtl"
    buf.script = "Arab"
    buf.language = "ur" if any(c in _URDU for c in word) else "ar"
    hb.shape(font, buf, {})
    return [i.codepoint for i in buf.glyph_infos]


def read_words(paths: Iterable[Path]) -> list[str]:
    words: set[str] = set()
    for p in paths:
        for line in Path(p).read_text(encoding="utf-8").splitlines():
            for w in line.replace("_", " ").split():
                if w and all("\u0600" <= c <= "\u06ff" or c in "\u200c\u200d" for c in w):
                    words.add(w)
    return sorted(words)


def build(font_path: Path, words: list[str], out: Path) -> dict:
    """Write `out` as TSV: glyph key -> word(s) (several words joined by '|')."""
    font = hb.Font(hb.Face(font_path.read_bytes()))
    started = time.perf_counter()
    index: dict[str, list[str]] = {}
    unshapeable = 0
    for w in words:
        gids = shape_gids(font, w)
        if not gids or 0 in gids:
            unshapeable += 1
            continue
        index.setdefault(key_of(gids), []).append(w)
    out.write_text("".join(f"{k}\t{'|'.join(v)}\n" for k, v in index.items()), encoding="utf-8")
    return {"words": len(words), "keys": len(index), "unshapeable": unshapeable,
            "ambiguous_keys": sum(len(v) > 1 for v in index.values()),
            "seconds": round(time.perf_counter() - started, 1)}


class Lexicon:
    def __init__(self, path: Path, spacers: frozenset[int] = frozenset()):
        """`spacers`: inkless glyphs the font adds after some letters. A PDF's words come
        without them, so they are left out of the keys."""
        self.index: dict[str, list[str]] = {}
        skip = {str(g) for g in spacers}
        for line in path.read_text(encoding="utf-8").splitlines():
            k, _, v = line.partition("\t")
            if skip:
                k = " ".join(g for g in k.split(" ") if g not in skip)
            self.index.setdefault(k, []).extend(v.split("|"))

    def resolve(self, gids: list[int], pdf_text: str) -> str | None:
        cands = self.index.get(key_of(gids))
        if not cands:
            return None
        have = to_search("".join(c for c in pdf_text if not is_mark(c))).replace(" ", "")
        fitting = {to_search(c): c for c in cands if _subsequence(have, to_search(c))}
        if len(fitting) != 1:
            return None  # nothing fits, or two different words fit: leave the text alone
        return next(iter(fitting.values()))


def _subsequence(small: str, big: str) -> bool:
    it = iter(big)
    return all(ch in it for ch in small)
