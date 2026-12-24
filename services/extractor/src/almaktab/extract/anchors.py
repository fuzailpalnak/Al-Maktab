"""Which letter a separately drawn mark or dot belongs to, from the font's own attachment points.

Word draws a mark immediately before its letter, and the rest of the extractor relies on it.
Other producers (PrimoPDF, some macOS print paths) draw the letters of a line first and its vowels
and dots afterwards. Position alone does not settle the matter: the nearest box gave لَْيسَ for لَيْسَ.
The font does: GPOS gives every letter, and every letter inside a ligature, the point where each
class of mark is attached, so for the right letter the mark is drawn exactly where the font puts it.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from fontTools.ttLib import TTFont

NEAR = 0.2  # em: a mark further than this from a letter's attachment point is not on it (Word nudges by 0.15)
CLEAR = 0.03  # em: how much better the best letter must be than the next one


@dataclass(slots=True)
class Anchors:
    upem: int = 1000
    # glyph -> for each of its letters {(subtable, mark class): (x, y)}
    bases: dict[int, list[dict[tuple[int, int], tuple[int, int]]]] = field(default_factory=dict)
    marks: dict[int, dict[tuple[int, int], tuple[int, int]]] = field(default_factory=dict)

    @classmethod
    def read(cls, tt: TTFont) -> Anchors | None:
        if "GPOS" not in tt or tt["GPOS"].table.LookupList is None:
            return None
        out = cls(tt["head"].unitsPerEm)
        index = {n: i for i, n in enumerate(tt.getGlyphOrder())}
        serial = 0
        for lookup in tt["GPOS"].table.LookupList.Lookup:
            for st in lookup.SubTable:
                st = getattr(st, "ExtSubTable", st)
                if st.LookupType not in (4, 5):
                    continue
                serial += 1
                for g, rec in zip(st.MarkCoverage.glyphs, st.MarkArray.MarkRecord, strict=True):
                    a = rec.MarkAnchor
                    out.marks.setdefault(index[g], {})[(serial, rec.Class)] = (a.XCoordinate, a.YCoordinate)
                if st.LookupType == 4:
                    glyphs = st.BaseCoverage.glyphs
                    letters = [[r.BaseAnchor] for r in st.BaseArray.BaseRecord]
                else:
                    glyphs = st.LigatureCoverage.glyphs
                    letters = [[c.LigatureAnchor for c in a.ComponentRecord] for a in st.LigatureArray.LigatureAttach]
                for g, parts in zip(glyphs, letters, strict=True):
                    slots = out.bases.setdefault(index[g], [])
                    while len(slots) < len(parts):
                        slots.append({})
                    for slot, anchors in zip(slots, parts, strict=False):
                        for klass, a in enumerate(anchors):
                            if a is not None:
                                slot[(serial, klass)] = (a.XCoordinate, a.YCoordinate)
        return out if out.marks and out.bases else None

    def distance(self, base: int, mark: int, dx: float, dy: float) -> float | None:
        """How far (em) a mark drawn at (dx, dy) em from a letter's origin (y up) is from where the
        font attaches it, for the nearest letter of a ligature. None: they do not attach."""
        points = self.marks.get(mark)
        slots = self.bases.get(base)
        if not points or not slots:
            return None
        best = None
        for slot in slots:
            for key, (mx, my) in points.items():
                if key in slot:
                    bx, by = slot[key]
                    # Height counts for less: a vowel over a shadda or a dot is raised above its point.
                    d = abs((bx - mx) / self.upem - dx) + 0.3 * abs((by - my) / self.upem - dy)
                    if best is None or d < best:
                        best = d
        return best
