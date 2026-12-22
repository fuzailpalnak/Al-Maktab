"""Put list items back where they are printed.

Word numbers or bullets that share a list become one list in the PDF's tags, wherever they stand.
A book whose section titles are bullets then has titles of several pages in one list item, and a
title at the top of a page filed inside the footnote that ends the page before it. The tags are
right about what a list item is, but not about where it goes: that is read from the page.
"""

from __future__ import annotations

from math import inf
from statistics import median

from .model import Glyph

Key = tuple  # structure-tree path of a block: the index of each element among its siblings
Pos = tuple[int, float]  # (page, distance from the top)

LARGER_THAN_NOTES = 1.25


def _start(glyphs: list[Glyph]) -> Pos:
    drawn = [g for g in glyphs if g.text.strip()] or glyphs
    return min((g.page, g.baseline) for g in drawn)


def misfiled_in_notes(grouped: dict[Key, list[Glyph]], kinds: dict[Key, str],
                      note_lists: set[Key]) -> set[Key]:
    """The list items tagged inside a footnote (`note_lists`) that are not part of it: body text
    follows below them on the page, or they are set clearly larger than the footnotes."""
    lowest_body: dict[int, float] = {}
    note_sizes = []
    for key, glyphs in grouped.items():
        if key in note_lists:
            continue
        for g in glyphs:
            if not g.text.strip():
                continue
            if kinds[key] == "footnote":
                note_sizes.append(g.size)
            else:
                lowest_body[g.page] = max(lowest_body.get(g.page, 0.0), g.baseline)
    normal = median(note_sizes) if note_sizes else inf
    out = set()
    for key in note_lists:
        page, y = _start(grouped[key])
        size = median([g.size for g in grouped[key] if g.text.strip()] or [0.0])
        if lowest_body.get(page, 0.0) > y or size > LARGER_THAN_NOTES * normal:
            out.add(key)
    return out


def reading_order(grouped: dict[Key, list[Glyph]], kinds: dict[Key, str],
                  list_of: dict[Key, Key | None]) -> list[Key]:
    """Block keys in reading order: the structure tree's, except that a misplaced list item goes
    directly before the first element printed after it.

    `list_of` gives each list item's outermost list, or None for one misfiled in a footnote.
    Misplaced means misfiled, or printed on another page than the one its list begins on. A list
    within one page keeps its tagged place: it may stand beside a paragraph, not between its lines.
    """
    begins = {k: _start(g) for k, g in grouped.items()}
    list_page: dict[Key | None, int] = {}
    for k, lst in list_of.items():
        list_page[lst] = min(begins[k][0], list_page.get(lst, begins[k][0]))
    movable = [k for k, lst in list_of.items() if lst is None or begins[k][0] != list_page[lst]]
    if not movable:
        return sorted(grouped)
    fixed = sorted((begins[k], k) for k in grouped if kinds[k] not in ("list_item", "footnote"))
    first: dict[Key, Pos] = {}  # where each element of the tree begins on paper
    for pos, key in fixed:
        for n in range(1, len(key) + 1):
            first.setdefault(key[:n], pos)
    sort_key: dict[Key, tuple] = {k: k for k in grouped}
    for key in movable:
        pos = begins[key]
        after = next((k for p, k in fixed if p > pos), None)
        if after is not None:
            # the outermost element that begins below the item: a title goes before a whole table
            n = next(n for n in range(1, len(after) + 1) if first[after[:n]] > pos)
            sort_key[key] = (*after[: n - 1], after[n - 1] - 0.5, *pos)
        elif fixed:
            last = fixed[-1][1]
            sort_key[key] = (*last, inf, *pos)
        else:
            sort_key[key] = pos
    return sorted(grouped, key=lambda k: sort_key[k])
