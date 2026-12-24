"""Read every drawn glyph on a page together with the structure element it belongs to.

Why two passes over the page:
* `get_texttrace()` gives glyphs exactly as the content stream draws them: correct glyph ids,
  ligature glyphs whose ToUnicode text is already in logical order, and true positions.
* `get_text("rawdict", TEXT_COLLECT_STRUCTURE)` tells us which tagged-PDF element (P, H1,
  Footnote, LI, TD ...) each character belongs to, but MuPDF's own RTL handling there reverses
  characters *inside* ligatures, so we only use it as a lookup: (char, origin) -> element chain.

Glyphs drawn outside the structure tree of a tagged PDF are artifacts (running heads, page
numbers) and are dropped by the caller.
"""

from __future__ import annotations

import unicodedata
from collections import defaultdict
from dataclasses import dataclass

import pymupdf

from .anchors import CLEAR, NEAR
from .fonts import DROP, FontRegistry
from .ledger import Ledger
from .model import Glyph
from .pictures import Tree, as_glyphs, picture_words
from .symbols import decode_symbol, decode_vowel
from .text import RTL, letter_forms, text_class

STRUCT_FLAGS = (
    pymupdf.TEXT_PRESERVE_LIGATURES
    | pymupdf.TEXT_PRESERVE_WHITESPACE
    | pymupdf.TEXT_COLLECT_STRUCTURE
    | pymupdf.TEXT_MEDIABOX_CLIP
)


@dataclass(frozen=True, slots=True)
class Node:
    role: str  # standard role (P, H1, Note, LI, TD ...)
    raw: str  # role as written in the PDF (Footnote, Heading 1 ...)
    index: int  # index among its siblings; a chain of these is the element's identity


Chain = tuple[Node, ...]
ARTIFACT: Chain = ()


def _key(x: float, y: float) -> tuple[float, float]:
    # Position only: MuPDF's structured output re-orders the characters *inside* a ligature,
    # so the character at a given origin may differ from the trace; the origin does not.
    return round(x, 2), round(y, 2)


def _node(element: dict) -> Node:
    return Node(element.get("std") or element.get("raw") or "?", element.get("raw") or "", element.get("index", 0))


def _struct_lookup(page: pymupdf.Page, tagged: bool) -> dict[tuple, Chain]:
    lookup: dict[tuple, Chain] = {}
    page_no = page.number

    def walk(block: dict, chain: Chain) -> None:
        kind = block["type"]
        if kind == 2:  # structure element
            for child in block.get("blocks", ()):
                walk(child, (*chain, _node(block)))
        elif kind == 0:  # text
            if not chain:
                # Untagged PDFs: every MuPDF text block becomes its own paragraph.
                # Tagged PDFs: text outside the tree is an artifact.
                chain = ARTIFACT if tagged else (Node("P", "auto", page_no * 100_000 + block["number"]),)
            for line in block["lines"]:
                for span in line["spans"]:
                    for c in span["chars"]:
                        lookup.setdefault(_key(*c["origin"]), chain)

    for b in page.get_text("rawdict", flags=STRUCT_FLAGS)["blocks"]:
        walk(b, ())
    return lookup


def _row_index(lookup: dict[tuple, Chain]) -> dict[int, list[tuple[float, float, Chain]]]:
    """Reported characters bucketed by baseline (2 pt rows) for nearest-neighbour queries."""
    rows: dict[int, list[tuple[float, float, Chain]]] = {}
    for (x, y), chain in lookup.items():
        if chain is not ARTIFACT and chain:
            rows.setdefault(int(y // 2), []).append((x, y, chain))
    return rows


def _nearest(rows: dict[int, list[tuple[float, float, Chain]]], origin: tuple, size: float) -> Chain:
    x, y = origin
    best, best_d = ARTIFACT, 0.5 * size
    reach = int(0.3 * size // 2) + 1
    for r in range(int(y // 2) - reach, int(y // 2) + reach + 1):
        for kx, ky, chain in rows.get(r, ()):
            if abs(ky - y) <= 0.3 * size and abs(kx - x) <= best_d:
                best, best_d = chain, abs(kx - x)
    return best


def _glyph_units(chars) -> list[list]:
    """Characters grouped into drawn glyphs: a ligature is one gid followed by gid -1 continuations."""
    raw: list[list] = []
    for u, gid, origin, bbox in chars:
        if gid == -1 and raw:
            raw[-1][0] += chr(u)
        else:
            raw.append([chr(u), gid, origin, bbox])
    return raw


def page_glyphs(page: pymupdf.Page, tagged: bool, fonts: FontRegistry,
                ledger: Ledger | None = None, tree: Tree | None = None) -> tuple[list[tuple[Chain, Glyph]], dict]:
    """Return (chain, glyph) pairs in content-stream order, plus per-page counters.

    Every drawn glyph is counted in `ledger`; those set aside here are filed with their reason,
    the rest are filed by the caller once it knows what became of them. With the structure `tree`,
    pictures of words are read too, where the PDF states the words."""
    ledger = ledger if ledger is not None else Ledger()
    lookup = _struct_lookup(page, tagged)
    out: list[tuple[Chain, Glyph]] = []
    stats = {"glyphs": 0, "artifact": 0, "repaired": 0}
    drawn: set[tuple] = set()
    printed: dict[tuple, list[tuple[float, float, int]]] = {}  # (font, gid, size) -> origins, colour
    on_top: dict[tuple, tuple] = {}  # a glyph kept from a shadowed pair -> origin, colour on top
    seq = 0
    page_no = page.number + 1
    last_chain: Chain = ARTIFACT
    rows = None
    for span in page.get_texttrace():
        # 1. Group characters into glyphs: a ligature is one gid followed by gid -1 continuations.
        raw = _glyph_units(span["chars"])
        ledger.draw(page_no, len(raw))
        if span["type"] == 3:  # text render mode 3: neither filled nor stroked
            if any(r[0].strip() for r in raw):
                ledger.hidden.add(page_no)
        else:
            ledger.boxes[page_no].extend(r[3] for r in raw)
        dx, dy = span["dir"]
        if abs(dy) > 0.01 or dx < 0:
            ledger.add(page_no, "rotated", len(raw))
            continue
        size = span["size"]
        color = _rgb(span["color"])
        font = fonts.font_for(page.number, span["font"], [c[1] for c in span["chars"][:8]])
        # 2. Repair each glyph's text against its font, and find its structure element.
        items: list[tuple[str, int, tuple, tuple, Chain, str]] = []
        for text, gid, origin, bbox in raw:
            gid = fonts.bank_gid(font, gid)
            stamp = (font, gid, round(origin[0], 1), round(origin[1], 1))
            if stamp in drawn:  # the same glyph drawn again in place (outline/shadow effects)
                ledger.add(page_no, "duplicate")
                continue
            drawn.add(stamp)
            copies = printed.setdefault((font, gid, round(size, 1)), [])
            under = next((c for c in copies if c[2] != color and _is_shadow(c, origin, size)), None)
            if under is not None:
                on_top[(font, gid, *under[:2])] = (*origin, color)
                ledger.add(page_no, "duplicate")
                continue
            if bbox[2] - bbox[0] > 0.1 * size and any(_is_overprint(c, origin, color, size) for c in copies):
                ledger.add(page_no, "duplicate")
                continue
            copies.append((*origin, color))
            clean = "".join(c for c in decode_vowel(font, letter_forms(text)) if unicodedata.category(c) != "Cc" and c != "\ufffd")
            note = ""
            letters = fonts.dotted_letters(font)
            if letters and gid in letters.spacers:
                ledger.add(page_no, "invisible")
                continue
            if letters and gid in letters.bare_dots:
                # The dots of a letter, drawn apart from its shape. ToUnicode calls them a space.
                real, note = "", "dot"
            elif (symbol := decode_symbol(font, clean) or fonts.symbol_drawing(font, gid)) is not None:
                real, note = symbol, "symbol"
            elif letters and gid in letters.shapes and not clean:
                # A dotless shape the PDF does not name: its dots will tell which letter it is.
                real, note = " ", "shape"
            elif bbox[2] - bbox[0] < 0.01 * size and fonts.glyph_chars(font, gid) == "\u25cc":
                ledger.add(page_no, "invisible")  # the dotted circle that holds a lone mark, left empty
                continue
            elif not clean and fonts.is_space(font, gid):
                real = " "
            elif not clean:
                # No usable ToUnicode (U+0000 etc.): only the font can say what this glyph is.
                width = bbox[2] - bbox[0]
                real = "".join(c for c in fonts.resolve_space(font, gid, width) if unicodedata.category(c) != "Cc")
                if not real.strip():
                    if width < 0.2 * size:
                        ledger.add(page_no, "invisible")
                        continue
                    real, note = " ", "unidentified"  # takes up room, but the font cannot say as what
            else:
                real = fonts.repair(font, gid, clean, bbox[2] - bbox[0])
            if real == DROP and note != "dot":
                # Only a glyph the font does not name as a letter may vanish as justification.
                # A named letter reaching here is lost text, and must be counted as such.
                made_of = fonts.glyph_chars(font, gid)
                if made_of and any(unicodedata.category(c) not in ("Mn", "Me") for c in made_of):
                    real, note = " ", "unidentified"
                else:
                    ledger.add(page_no, "justification")
                    continue
            if real != text:
                stats["repaired"] += 1
            chain = lookup.get(_key(*origin), ARTIFACT)
            if chain is ARTIFACT:
                # MuPDF positions what it *thinks* the character is: when ToUnicode is wrong (a
                # letter mapped as a mark) its origin moves and the exact lookup misses. Take the
                # nearest reported character on the same baseline; furniture has none that close.
                if rows is None:
                    rows = _row_index(lookup)
                chain = _nearest(rows, origin, size)
            items.append((real, gid, origin, bbox, chain, clean, note))
        # 3. Glyphs MuPDF did not report (raised dots, marks, spaces) inside a tagged span take
        #    the element of their nearest tagged neighbour; wholly untagged spans stay artifacts.
        tagged_idx = [i for i, it in enumerate(items) if it[4] is not ARTIFACT]
        for i, (real, gid, origin, bbox, chain, hint, note) in enumerate(items):
            if chain is ARTIFACT and tagged_idx:
                near = min(tagged_idx, key=lambda j: abs(j - i))
                chain = items[near][4]
            elif chain is ARTIFACT and (real.isspace() or all(unicodedata.category(c) == "Mn" for c in real)):
                chain = last_chain
            seq += 1
            stats["glyphs"] += 1
            if chain is ARTIFACT:
                stats["artifact"] += 1
                ledger.add(page_no, "artifact")
                ledger.artifacts.append((page_no, real, origin[1]))
                continue
            out.append((chain, Glyph(
                text=real, gid=gid, font=font, size=size,
                x0=bbox[0], x1=bbox[2], y0=bbox[1], y1=bbox[3], baseline=origin[1],
                page=page_no, seq=seq, hint=hint, ox=origin[0], note=note, color=color,
            )))
            last_chain = chain
    for _, g in out:
        if top := on_top.get((g.font, g.gid, g.ox, g.baseline)):
            # Stand where the top copy does: its neighbours may have had no shadow.
            dx, dy = top[0] - g.ox, top[1] - g.baseline
            g.ox, g.baseline, g.color = top
            g.x0, g.x1, g.y0, g.y1 = g.x0 + dx, g.x1 + dx, g.y0 + dy, g.y1 + dy
    _marks_before_letters(out, fonts)
    stats["recomposed"] = _join_dots(out, fonts)
    if tree is not None and page.get_images():
        seq = max((g.seq for _, g in out), default=0)
        blocks = page.get_text("rawdict", flags=STRUCT_FLAGS | pymupdf.TEXT_PRESERVE_IMAGES)["blocks"]
        for path, text, box in picture_words(blocks, tree):
            read = as_glyphs(text, box, page_no, seq + 1)
            seq += len(read)
            stats["glyphs"] += len(read)
            stats["picture_words"] = stats.get("picture_words", 0) + 1
            ledger.draw(page_no, len(read))
            ledger.boxes[page_no].append(box)
            chain = tuple(_node(b) for b in path)
            out.extend((chain, g) for g in read)
    return out, stats


def _rgb(color) -> int:
    parts = [round(255 * c) for c in color or (0,)]
    if len(parts) == 4:  # CMYK
        parts = [round((255 - c) * (255 - parts[3]) / 255) for c in parts[:3]]
    if len(parts) != 3:
        parts = parts[:1] * 3
    return parts[0] << 16 | parts[1] << 8 | parts[2]


def _is_shadow(first: tuple[float, float, int], origin: tuple, size: float) -> bool:
    """Whether the same glyph, drawn again in another colour, is slightly to the side *and* below
    or above: a title over its drop shadow. A letter that merely repeats moves along the line."""
    dx, dy = abs(origin[0] - first[0]) / size, abs(origin[1] - first[1]) / size
    return 0.01 < dx < 0.08 and 0.01 < dy < 0.08


def _is_overprint(first: tuple[float, float, int], origin: tuple, color: int, size: float) -> bool:
    """Whether the same glyph is drawn again in the same colour a hair away, to make it bolder. No
    letter is that narrow, so it cannot be a second one."""
    return first[2] == color and abs(origin[0] - first[0]) < 0.07 * size and abs(origin[1] - first[1]) < 0.07 * size


def _marks_before_letters(pairs: list[tuple[Chain, Glyph]], fonts: FontRegistry) -> None:
    """Where a producer draws marks after their letters, move each to just before its letter, the
    order everything downstream relies on. Only marks the font's attachment points place on a letter
    are moved (see anchors.py): on a page where the usual order plainly does not hold any of them, on
    others just the dots that are not on the letter that follows."""
    glyphs = [g for _, g in pairs]
    is_mark = [g.note == "dot" or fonts.is_mark(g) for g in glyphs]

    def distance(m: Glyph, b: Glyph) -> float | None:
        points = fonts.anchors(m.font) if fonts.same_font(m.font, b.font) and abs(m.size - b.size) < 0.1 else None
        if points is None:
            return None
        return points.distance(b.gid, m.gid, (m.ox - b.ox) / b.size, (b.baseline - m.baseline) / b.size)

    def takes(b: int, m: Glyph) -> bool:
        """Whether a dotless shape makes a letter with these dots (ف has its own: ی's are not its)."""
        table = fonts.dotted_letters(m.font)
        if table is None or m.gid not in table.bare_dots or glyphs[b].gid not in table.shapes:
            return table is None or m.gid not in table.bare_dots or glyphs[b].note != "shape"
        return table.takes(glyphs[b].gid, m.gid)

    following: dict[int, int] = {}
    nxt = None
    for i in range(len(glyphs) - 1, -1, -1):
        if not is_mark[i]:
            nxt = i
        elif nxt is not None:
            following[i] = nxt
    marks = [i for i, m in enumerate(is_mark) if m and fonts.anchors(glyphs[i].font) is not None]
    astray = []
    for i in marks:
        d = distance(glyphs[i], glyphs[following[i]]) if i in following else None
        if d is None or d > NEAR:
            astray.append(i)
    if len(astray) > 0.1 * len(marks):
        _settle_cascades([g for g, m in zip(glyphs, is_mark, strict=True) if not m], fonts)
    else:
        marks = [i for i in astray if glyphs[i].note == "dot"]
        if not marks:
            return
    letters = [i for i, m in enumerate(is_mark) if not m and not glyphs[i].text.isspace() or glyphs[i].note == "shape"]
    moved: dict[int, list[int]] = defaultdict(list)
    unsure: list[tuple[int, list[tuple[float, int]]]] = []
    for i in marks:
        m = glyphs[i]
        if m.note != "dot" and i in following and m.size == glyphs[following[i]].size:
            b = glyphs[following[i]]
            if (len(b.text) > 1 and distance(m, b) is None and abs(m.ox - b.ox) < 0.005 * m.size
                    and fonts.same_font(m.font, b.font) and abs(m.baseline - b.baseline) < 0.005 * m.size):
                continue  # drawn at the very origin of the ligature after it (حصۂ): it is that one's
        near = [b for b in letters if abs(glyphs[b].ox - m.ox) < 2.5 * m.size
                and abs(glyphs[b].baseline - m.baseline) < 2 * m.size]
        fits = sorted((d, b) for b in near if takes(b, m) and (d := distance(m, glyphs[b])) is not None
                      and d <= 2 * NEAR)
        if fits and fits[0][0] <= NEAR and (len(fits) == 1 or fits[1][0] - fits[0][0] >= CLEAR):
            moved[fits[0][1]].append(i)
        elif fits:
            unsure.append((i, fits))

    def lacking(b: int, extra: tuple[int, ...] = ()) -> bool:
        """Whether a dotless shape makes no letter with the dots it has been given."""
        table = fonts.dotted_letters(glyphs[b].font)
        return table is not None and glyphs[b].gid in table.shapes and not table.complete(
            glyphs[b].gid, [glyphs[i].gid for i in (*moved.get(b, ()), *extra)])

    # Dots two letters could carry, or drawn a little off: the letter that is none without them.
    for i, fits in sorted(unsure, key=lambda u: u[1][0][0]):
        need = [b for _, b in fits if glyphs[i].note == "dot" and lacking(b) and not lacking(b, (i,))]
        if need or fits[0][0] <= NEAR:
            moved[need[0] if need else fits[0][1]].append(i)
    gone = {i for group in moved.values() for i in group}
    order: list[int] = []
    for i in range(len(pairs)):
        if i not in gone:
            order.extend(moved.get(i, ()))
            order.append(i)
    first = min((g.seq for g in glyphs), default=0)
    pairs[:] = [pairs[i] for i in order]
    for seq, (_, g) in enumerate(pairs, first):
        g.seq = seq


def _settle_cascades(letters: list[Glyph], fonts: FontRegistry) -> None:
    """Put the raised letters of a Nastaleeq word on its line. `_join_dots` does so where a word is
    drawn in one go; here raised letters come later, so go by touch: each joins the one to its left."""
    drawn = sorted((g for g in letters if fonts.dotted_letters(g.font) is not None
                    and (g.text.strip() or g.note == "shape")), key=lambda g: g.x0)
    for i, g in enumerate(drawn):
        touching = [p for p in drawn[max(0, i - 60):i] if fonts.same_font(p.font, g.font)
                    and abs(p.size - g.size) <= 0.1 * g.size  # not a title over its subtitle
                    and abs(p.x1 - g.x0) <= 0.1 * g.size
                    and 0.02 * g.size < p.baseline - g.baseline < g.size]
        level = any(abs(p.x1 - g.x0) <= 0.1 * g.size and abs(p.baseline - g.baseline) <= 0.02 * g.size
                    for p in drawn[max(0, i - 60):i])
        if touching and not level:
            g.baseline = min(touching, key=lambda p: abs(p.x1 - g.x0)).baseline


def _stacked_on(previous: Glyph, g: Glyph) -> bool:
    """Whether a letter stands on the one drawn before it, to its left, in a typeface whose letters
    are not known to stack (Noori Nastaliq Web: the ن of منہج sits nearer the line above)."""
    return (previous.font == g.font and abs(previous.size - g.size) < 0.1
            and text_class(previous.text) == RTL == text_class(g.text)
            and abs(g.x0 - previous.x1) <= 0.1 * g.size
            and 0.1 * g.size < previous.baseline - g.baseline < 1.2 * g.size)


def _join_dots(pairs: list[tuple[Chain, Glyph]], fonts: FontRegistry) -> int:
    """Give every dotless letter shape the letter its dots make it. Dots, like all marks, are
    drawn immediately before their letter. Also puts stacked letters on their word's baseline.
    Returns how many letters ToUnicode had wrong."""
    changed = 0
    pending: list[int] = []
    previous: Glyph | None = None
    for i, (chain, g) in enumerate(pairs):
        if g.note == "dot" or fonts.is_mark(g):
            if previous is not None and _stacked_on(previous, g):
                g.baseline = previous.baseline  # a font may class a letter without width as a mark
            pending.append(i)
            continue
        letters = fonts.dotted_letters(g.font)
        if letters and g.gid in letters.shapes:
            marks = [j for j in pending if fonts.same_font(pairs[j][1].font, g.font)]
            letter, used = letters.compose(g.gid, [pairs[j][1].gid for j in marks], g.text,
                                               [pairs[j][1].x0 for j in marks])
            if letter is not None:
                changed += letter != g.text
                g.text = g.hint = letter
                for j in (marks[k] for k in used):
                    pairs[j][1].text, pairs[j][1].note = "", "dot"
                if g.note == "shape":
                    g.note = ""
            elif g.note == "shape":
                g.note = "unidentified"
            for j in marks:
                pairs[j][1].owner = g.seq
            # Nastaleeq words descend to the baseline at their last letter, which is drawn first.
            # The letters stacked above it belong to its line, however high they sit.
            if (g.gid in letters.inner and previous is not None and previous.font == g.font
                    and 0 <= previous.baseline - g.baseline < 1.5 * g.size
                    and 0 <= g.ox - previous.ox < 2 * g.size):
                g.baseline = previous.baseline
        elif previous is not None and _stacked_on(previous, g):
            g.baseline = previous.baseline
        for j in pending:
            if pairs[j][1].note == "dot":
                pairs[j] = (chain, pairs[j][1])
                pairs[j][1].owner = g.seq
        pending = []
        previous = g
    return changed
