"""Letters a Nastaleeq font draws in two pieces: a dotless shape, and its dots.

Alvi Nastaleeq and its descendants (Jameel Noori, Payami) have ready-made ligatures for common
words and build everything else from shapes shared by several letters: ب پ ت ٹ ث are one shape
under different dots. The PDF then draws the dots as a glyph of their own, which Word's ToUnicode
calls a space, and gives the shape to whichever letter it met first in the book. Read literally,
قیامت becomes قیامب, قریب becomes قزیب and طرح becomes طرخ.

The font states the truth: a GSUB multiple substitution (type 2) splits each letter into its
shape, its dots and, for some, an inkless spacer. We read that table backwards. Later contextual
substitutions swap shapes and dots for variants of themselves; following them forward tells which
letters a variant can come from.
"""

from __future__ import annotations

import unicodedata
from collections import defaultdict
from dataclasses import dataclass, field
from itertools import combinations, product

from fontTools.ttLib import TTFont

_MARK = 3  # GDEF glyph class
# Letters that share shape *and* dots; the first one present is Urdu's own.
_PREFERRED = "کیہھ"


def _urdu_first(found: set[str]) -> list[str]:
    return sorted(found, key=lambda t: (-sum(c in _PREFERRED for c in t), t))


@dataclass(slots=True)
class DottedLetters:
    # (shape glyph, sorted dot classes) -> the letters drawn that way
    letters: dict[tuple[int, tuple[int, ...]], list[str]] = field(default_factory=dict)
    shapes: frozenset[int] = frozenset()
    # glyphs fused, after the split, from several shapes (ٮ + ا): glyph -> its shapes
    fused: dict[int, list[int]] = field(default_factory=dict)
    dot_class: dict[int, int] = field(default_factory=dict)  # dot glyph -> its base variant
    bare_dots: frozenset[int] = frozenset()  # dots that are no character by themselves
    spacers: frozenset[int] = frozenset()
    inner: frozenset[int] = frozenset()  # shapes that join a following letter (initial, medial)

    def compose(self, shape: int, marks: list[int], hint: str, places: list[float] | None = None) -> tuple[str | None, list[int]]:
        """(letter, indexes of `marks` used up by it) for a shape and the marks drawn on it.
        `hint` (ToUnicode) only chooses between letters the font draws identically, and never
        an Arabic kaf or yeh over Urdu's own. `places` are the marks' x positions."""
        dots = [i for i, m in enumerate(marks) if m in self.dot_class]
        # A hamza or madda can be part of the letter or typed after it: try the fuller reading first.
        for used in (dots, [i for i in dots if marks[i] in self.bare_dots]):
            found = self._read(shape, tuple(sorted(self.dot_class[marks[i]] for i in used)))
            if found:
                keep = hint in found and not any(c in "كيى" for c in hint)
                if not keep and len(found) > 1:
                    # One dot over a ligature may be on either letter, خر or حز. The PDF's text may
                    # hold the first letter only; it is right about that one. Several dots follow
                    # their letters from right to left, سنتا and not ستنا.
                    if hint and hint[0] not in "كيى":
                        found = [f for f in found if f.startswith(hint[0])] or found
                    if places and len(found) > 1 and shape in self.fused:
                        found = self._in_order(shape, [(marks[i], places[i]) for i in used], found)
                return (hint if keep else found[0]), used
        return None, []

    def _in_order(self, shape: int, dots: list[tuple[int, float]], found: list[str]) -> list[str]:
        """The readings that give the dots further right to the earlier letters, if any do."""
        dots = sorted(dots, key=lambda d: -d[1])
        kinds = [self.dot_class[g] for g, _ in dots]
        # dots drawn at one place (over and under each other) may be in either order
        orders = {tuple(kinds)}
        for i in range(len(dots) - 1):
            if dots[i][1] - dots[i + 1][1] < 0.5:
                orders |= {(*o[:i], o[i + 1], o[i], *o[i + 2:]) for o in orders}

        def readings(parts: list[int], left: tuple[int, ...]) -> set[str]:
            if not parts:
                return set() if left else {""}
            return {a + b for n in range(len(left) + 1) if (heads := self._read(parts[0], tuple(sorted(left[:n]))))
                    for a, b in product(heads, readings(parts[1:], left[n:]))}

        good = set().union(*(readings(self.fused[shape], o) for o in orders))
        return [f for f in found if f in good] or found

    def complete(self, shape: int, dots: list[int]) -> bool:
        """Whether some letter is drawn as this shape under exactly these dots."""
        return bool(self._read(shape, tuple(sorted(self.dot_class[d] for d in dots if d in self.dot_class))))

    def takes(self, shape: int, dot: int) -> bool:
        """Whether some letter is drawn as this shape (or a part of it) under this dot."""
        kind = self.dot_class.get(dot)
        parts = {shape, *self.fused.get(shape, ())}
        return any(g in parts and kind in dots and found for (g, dots), found in self.letters.items())

    def _read(self, shape: int, dots: tuple[int, ...]) -> list[str]:
        """The letters `shape` makes under exactly these dots, Urdu's own first."""
        key = (shape, dots)
        if key not in self.letters:
            self.letters[key] = _urdu_first(self._share_out(self.fused.get(shape, []), dots))
        return self.letters[key]

    def _share_out(self, parts: list[int], dots: tuple[int, ...]) -> set[str]:
        """Every reading of fused shapes that gives each part its dots and leaves none over."""
        if not parts:
            return set()
        if len(parts) == 1:
            return set(self._read(parts[0], dots))
        found: set[str] = set()
        for n in range(len(dots) + 1):
            for mine in combinations(range(len(dots)), n):
                head = self._read(parts[0], tuple(dots[i] for i in mine))
                if head:
                    rest = self._share_out(parts[1:], tuple(d for i, d in enumerate(dots) if i not in mine))
                    found |= {a + b for a, b in product(head, rest)}
        return found

    @classmethod
    def read(cls, tt: TTFont) -> DottedLetters | None:
        if "GSUB" not in tt or "GDEF" not in tt or tt["GDEF"].table.GlyphClassDef is None:
            return None
        index = {n: i for i, n in enumerate(tt.getGlyphOrder())}
        marks = {index[n] for n, c in tt["GDEF"].table.GlyphClassDef.classDefs.items() if c == _MARK and n in index}
        # Alvi and Jameel class their madda as a base glyph; its character says otherwise.
        marks |= {index[n] for cp, n in (tt.getBestCmap() or {}).items() if unicodedata.category(chr(cp)) == "Mn"}
        gsub = tt["GSUB"].table
        inner_lookups = {li for rec in gsub.FeatureList.FeatureRecord if rec.FeatureTag in ("init", "medi")
                         for li in rec.Feature.LookupListIndex}
        inner: set[int] = set()
        joining = {li for rec in gsub.FeatureList.FeatureRecord if rec.FeatureTag in ("init", "medi", "fina")
                   for li in rec.Feature.LookupListIndex}
        chars: dict[int, set[str]] = defaultdict(set)
        for cp, name in (tt.getBestCmap() or {}).items():
            if 0x0621 <= cp <= 0x06D3 and chr(cp).isalpha():
                chars[index[name]].add(chr(cp))
        nominal = {g: set(c) for g, c in chars.items()}
        variants: dict[int, set[int]] = defaultdict(set)
        split: dict[int, list[int]] = {}
        fused: dict[int, list[int]] = {}
        for li, lookup in enumerate(gsub.LookupList.Lookup):
            for st in lookup.SubTable:
                st = getattr(st, "ExtSubTable", st)
                if st.LookupType == 1:
                    for a, b in st.mapping.items():
                        if li in inner_lookups:
                            inner.add(index[b])
                        if li in joining:
                            chars[index[b]] |= nominal.get(index[a], set())
                        else:
                            variants[index[a]].add(index[b])
                elif st.LookupType == 4 and split:  # only what is fused after the split
                    for a, ligs in st.ligatures.items():
                        for lig in ligs:
                            fused[index[lig.LigGlyph]] = [index[a], *(index[c] for c in lig.Component)]
                elif st.LookupType == 2:
                    split.update({index[a]: [index[x] for x in seq] for a, seq in st.mapping.items()})
        split = {g: seq for g, seq in split.items() if chars.get(g)}
        if not split or not any("ٹ" in chars[g] for g in split):
            return None  # not an Urdu typeface built this way (Traditional Arabic splits a few too)

        def reach(g: int) -> set[int]:
            seen, todo = {g}, [g]
            while todo:
                for n in variants.get(todo.pop(), ()):
                    if n not in seen:
                        seen.add(n)
                        todo.append(n)
            return seen

        out = cls()
        dots = {p for seq in split.values() for p in seq[1:] if p in marks}
        spacers = {p for seq in split.values() for p in seq[1:] if p not in marks}
        for d in sorted(dots):
            family = reach(d) & marks
            base = min([d, *(out.dot_class[v] for v in family if v in out.dot_class)])
            for v in family:
                out.dot_class[v] = base
        table: dict[tuple, set[str]] = defaultdict(set)
        for g, (shape, *rest) in split.items():
            key = tuple(sorted(out.dot_class[p] for p in rest if p in marks))
            for v in reach(shape):
                table[(v, key)] |= chars[g]
        out.letters = {k: _urdu_first(v) for k, v in table.items()}
        single = {k[0] for k in table}
        out.fused = {lig: parts for lig, parts in fused.items()
                     if lig not in single and all(p in single for p in parts)}
        out.shapes = frozenset(single | set(out.fused))
        final = {v for g, seq in split.items() if g not in inner for v in reach(seq[0])}
        out.inner = frozenset({v for g, seq in split.items() if g in inner for v in reach(seq[0])} - final)
        spoken = {index[n] for n in (tt.getBestCmap() or {}).values()}
        out.bare_dots = frozenset(d for d in out.dot_class if d not in spoken)
        out.spacers = frozenset(v for s in spacers for v in reach(s))
        return out
