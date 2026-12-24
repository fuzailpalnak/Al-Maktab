"""Turn the glyphs of one block into logical-order text.

PDF producers (Word, macOS Quartz) draw right-to-left text in *visual* left-to-right order, one
glyph at a time, where a glyph may stand for several letters (Nastaleeq / Naskh ligatures).
Generic extractors reverse *characters*, which scrambles every ligature (اہلل instead of اللہ).
We reverse *glyph units* instead, then restore embedded left-to-right runs (Latin, numbers).

Combining marks (harakat) are drawn as separate zero-advance glyphs; they are attached to the
base glyph whose box contains the mark's centre, at the letter position inside a ligature.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from itertools import combinations
from statistics import median

from .model import Glyph
from .text import LTR, NEUTRAL, NUM, NUMBER_JOINERS, RTL, all_marks, is_mark, mirror, text_class


@dataclass(slots=True)
class Unit:
    """A base glyph plus the marks drawn on it; the atom of reordering."""

    glyph: Glyph | None  # None for synthetic spaces
    text: str
    cls: str
    sup: bool = False
    mark_glyphs: list[Glyph] = field(default_factory=list)

    @property
    def is_space(self) -> bool:
        return self.text.isspace()


@dataclass(slots=True)
class Line:
    baseline: float
    size: float
    glyphs: list[Glyph] = field(default_factory=list)
    sup: set[int] = field(default_factory=set)  # id() of superscript glyphs


def block_direction(glyphs: list[Glyph]) -> str:
    rtl = ltr = 0
    for g in glyphs:
        if g.note == "symbol":
            continue  # an honorific is Arabic in any language: it says nothing about direction
        for ch in g.text:
            c = text_class(ch)
            if c == RTL:
                rtl += 1
            elif c == LTR:
                ltr += 1
    return "rtl" if rtl and rtl >= ltr else "ltr"


def has_direction(glyphs: list[Glyph]) -> bool:
    """Whether any letter tells the direction; "679)]", the end of a wrapped reference, has none."""
    return any(g.note != "symbol" and text_class(ch) in (RTL, LTR) for g in glyphs for ch in g.text)


def build_lines(glyphs: list[Glyph], component=None, unshaped=None) -> tuple[list[Line], dict[int, list[tuple[int, Glyph]]]]:
    """Group one page's glyphs of a block into lines; attach marks. Returns lines + attachments.
    `unshaped(glyph)` tells whether its font has no shaping tables anywhere (see _share_out)."""
    is_dot = lambda g: g.note == "dot" or all_marks(g.text)
    bases = [g for g in glyphs if not is_dot(g)]
    marks = [g for g in glyphs if is_dot(g)]
    sized = [g.size for g in bases if not g.text.isspace()] or [g.size for g in glyphs] or [10.0]
    med = median(sized)
    raised = _raised_markers(bases)
    normal = sorted((g for g in bases if g.size >= 0.8 * med and id(g) not in raised),
                    key=lambda g: (g.baseline, g.x0))
    small = [g for g in bases if g.size < 0.8 * med or id(g) in raised]

    lines: list[Line] = []
    for g in normal:
        cur = lines[-1] if lines else None
        if cur and abs(g.baseline - cur.baseline) <= 0.3 * max(g.size, cur.size):
            cur.glyphs.append(g)
        else:
            lines.append(Line(g.baseline, g.size, [g]))

    # Nastaleeq cascades: a lone glyph or two drawn off the baseline (raised dots, the start of
    # a stacked word) is part of the nearest real line, not a line of its own.
    major = [ln for ln in lines if len(ln.glyphs) > 2 or any(g.text.isspace() for g in ln.glyphs)]
    if major and len(major) < len(lines):
        for ln in [ln for ln in lines if ln not in major]:
            near = min(major, key=lambda m: abs(m.baseline - ln.baseline))
            if abs(near.baseline - ln.baseline) <= 0.8 * max(near.size, ln.size):
                near.glyphs.extend(ln.glyphs)
                ln.glyphs = []
        lines = [ln for ln in lines if ln.glyphs]

    # Small glyphs: footnote markers (raised) or small inline text on an existing line.
    for g in small:
        best, best_d = None, None
        for ln in lines:
            rise = ln.baseline - g.baseline
            if -0.25 * ln.size <= rise <= 0.8 * ln.size:
                d = abs(rise)
                if best_d is None or d < best_d:
                    best, best_d = ln, d
        if best is None:
            lines.append(Line(g.baseline, g.size, [g]))
            continue
        best.glyphs.append(g)
        if best.baseline - g.baseline > 0.15 * best.size:
            best.sup.add(id(g))
    lines.sort(key=lambda ln: ln.baseline)

    attached: dict[int, list[tuple[int, Glyph]]] = {}
    used_hints: dict[int, list[int]] = {}
    for m in sorted(marks, key=lambda g: g.seq):
        _attach_mark(m, lines, attached, component, used_hints)
    for ln in lines:
        for g in ln.glyphs:
            if unshaped and len(g.text) > 1 and attached.get(id(g)) and unshaped(g):
                attached[id(g)] = _share_out(g, attached[id(g)])
    return lines, attached


def _raised_markers(bases: list[Glyph]) -> set[int]:
    """id() of the glyphs of footnote markers, "(3)", that are small and raised beside the word
    drawn just before or just after them. The block's median size does not show it where a long reference in small print
    pulls the median down: the marker then made a line of its own above its word."""
    out: set[int] = set()
    word: Glyph | None = None  # the last glyph drawn that is not part of a marker
    run: list[Glyph] = []

    def beside(w: Glyph | None) -> bool:
        return w is not None and all(
            g.size < 0.8 * w.size and 0.15 * w.size < w.baseline - g.baseline <= 0.8 * w.size
            and abs(g.x0 - w.x0) < 3 * w.size for g in run)

    def close(after: Glyph | None) -> None:
        if any(text_class(g.text) == NUM for g in run) and (beside(word) or beside(after)):
            out.update(id(g) for g in run)
            # its blanks are raised with it, and would keep it on a line of their own
            out.update(id(b) for b in bases if b.text.isspace() and b.size < 1.05 * run[0].size
                       and abs(b.baseline - run[0].baseline) < 0.1 * b.size
                       and any(abs(b.x0 - g.x0) < 2 * g.size for g in run))

    for g in sorted(bases, key=lambda g: g.seq):
        if g.text.isspace():
            continue
        if (g.text in "()[]" or text_class(g.text) == NUM) and (word is None or g.size < 0.8 * word.size):
            if run and abs(g.baseline - run[-1].baseline) > 0.1 * g.size and not _number_in_brackets(run[-1], g):
                close(g)
                run = []
            run.append(g)
            continue
        close(g)
        word, run = g, []
    close(None)
    return out


def _number_in_brackets(a: Glyph, b: Glyph) -> bool:
    """Whether one is a bracket and the other a smaller digit inside it, set a little lower."""
    small, large = sorted((a, b), key=lambda g: g.size)
    return (text_class(small.text) == NUM and large.text in "()[]" and small.size < 0.8 * large.size
            and 0 < small.baseline - large.baseline < 0.3 * large.size)


_VOWELS = frozenset("\u064b\u064c\u064d\u064e\u064f\u0650\u0652")
_SHADDA = "\u0651"


def _share_out(base: Glyph, marks: list[tuple[int, Glyph]]) -> list[tuple[int, Glyph]]:
    """Marks of a ligature whose font has no anchors to say which letter each is on: decide them
    together. Shapers draw them last letter first, and a letter has one vowel, so as many marks
    as letters leave no choice. With fewer, the bare letters are those that vocalised Arabic
    leaves bare (ا ى, a ي or و that lengthens the vowel before it, the ل before a doubled
    letter), and the marks' positions decide what is still open."""
    k = len(base.text)
    if any(is_mark(c) or text_class(c) != RTL for c in base.text):
        return marks
    if any(m.note or not m.text or not set(m.text) <= _VOWELS | {_SHADDA, "\u0670"} for _, m in marks):
        return marks
    groups: list[list[Glyph]] = []  # what one letter carries, in reading order
    for _, m in sorted(marks, key=lambda a: -a[1].seq):
        last = groups[-1] if groups else None
        if (last and (m.text == _SHADDA) != (last[0].text == _SHADDA) and len(last) == 1
                and _SHADDA not in (m.text + last[0].text).replace(_SHADDA, "", 1)
                and abs(m.x0 - last[0].x0) < 0.2 * base.size):
            last.append(m)
        else:
            groups.append([m])
    if len(groups) > k or any(sum(c in _VOWELS for m in gr for c in m.text) > 1 for gr in groups):
        return marks
    if len(groups) < k and base.text[-1] in "اى" and any("\u064b" in m.text for _, m in marks):
        return marks  # both spellings are in use, ًا and اً: nothing here says which was typed
    width = (base.x1 - base.x0) or 1.0

    def cost(letters: tuple[int, ...]) -> tuple[int, int, float]:
        on = {i: "".join(m.text for m in gr) for i, gr in zip(letters, groups, strict=True)}
        odd = 0
        for i, ch in enumerate(base.text):
            if i in on:
                continue
            before = on.get(i - 1, "")
            long = ch in "اى" or ch in "يی" and "\u0650" in before or ch == "و" and "\u064f" in before
            odd += not (long or ch == "ل" and _SHADDA in on.get(i + 1, ""))
        away = sum(abs((base.x1 - (gr[0].x0 + gr[0].x1) / 2) / width - (i + 0.5) / k)
                   for i, gr in zip(letters, groups, strict=True))
        return sum(base.text[i] in "اى" for i in letters), odd, away

    best = min(combinations(range(k), len(groups)), key=cost)
    return [(i, m) for i, gr in zip(best, groups, strict=True)
            for m in sorted(gr, key=lambda m: m.text != _SHADDA)]


def _attach_mark(m: Glyph, lines: list[Line], attached: dict[int, list[tuple[int, Glyph]]],
                 component=None, used_hints: dict[int, list[int]] | None = None) -> None:
    if not lines:
        return
    if m.owner >= 0:
        # A letter's own dots: known from the stream, wherever they are drawn. In a Nastaleeq
        # cascade dots can sit closer to the line above than to their own.
        base = next((g for ln in lines for g in ln.glyphs if g.seq == m.owner), None)
        if base is not None:
            idx = max(len(base.text) - 1, 0)
            if m.text and m.text != "\u0670" and component and idx and (on := component(base, m)) is not None and on <= idx:
                idx = on  # a vowel, unlike a dot, is on one letter of a ligature (سُنا; تعالیٰ is spelled with it last)
            attached.setdefault(id(base), []).append((idx, m))
            return
    mc = (m.x0 + m.x1) / 2
    line = _line_of_next_letter(m, mc, lines) or min(lines, key=lambda ln: abs(ln.baseline - m.baseline))
    candidates = [g for g in line.glyphs if not g.text.isspace()]
    if not candidates:
        line.glyphs.append(m)
        return
    # Word and macOS both draw a mark immediately before the letter it belongs to. Geometry
    # alone is ambiguous where letters meet (a damma at the boundary of م and له), so the next
    # letter in drawing order wins when it is close in the stream and plausibly under the mark.
    following = [g for g in candidates if g.seq > m.seq]
    nxt = min(following, key=lambda g: g.seq) if following else None
    if (nxt is not None and nxt.seq - m.seq <= 4
            and nxt.x0 - 0.5 * nxt.size <= mc <= nxt.x1 + 0.5 * nxt.size):
        base = nxt
    else:
        inside = [g for g in candidates if g.x0 - 0.01 <= mc <= g.x1 + 0.01]
        pool = inside or candidates
        base = min(pool, key=lambda g: abs((g.x0 + g.x1) / 2 - mc))
    # Which letter of a ligature does the mark sit on? First ask the PDF's own text: Word maps
    # a ligature to the text of one occurrence, so a same mark there names its letter (لِح).
    letters = [i for i, ch in enumerate(base.text) if not is_mark(ch)]
    idx = letters[-1] if letters else 0
    # 1. the font's own ligature anchors; 2. the PDF's text (each hint used once);
    # 3. the mark's position across the ligature's width.
    anchored = component(base, m) if component and len(letters) > 1 else None
    used = (used_hints if used_hints is not None else {}).setdefault(id(base), [])
    hinted = None if anchored is not None else _hinted_letter(base, m.text, skip=used)
    if anchored is not None and anchored < len(letters):
        idx = letters[anchored]
    elif hinted is not None and hinted[0] < len(letters):
        idx = letters[hinted[0]]
        used.append(hinted[1])
    elif len(letters) > 1 and base.x1 > base.x0:
        frac = (base.x1 - mc) / (base.x1 - base.x0)
        if text_class(base.text) == LTR:
            frac = 1 - frac
        idx = letters[min(len(letters) - 1, max(0, int(frac * len(letters))))]
    attached.setdefault(id(base), []).append((idx, m))


def _line_of_next_letter(m: Glyph, mc: float, lines: list[Line]) -> Line | None:
    """The line of the letter drawn right after a mark, when the mark is plausibly on it. A vowel
    over a tall letter (لأَ) can be nearer the baseline of the line above than its own."""
    after = [(g.seq, ln, g) for ln in lines for g in ln.glyphs if g.seq > m.seq and not g.text.isspace()]
    if not after:
        return None
    seq, line, g = min(after, key=lambda a: a[0])
    if (seq - m.seq <= 4 and abs(g.baseline - m.baseline) <= g.size  # the highest seen is 0.96
            and g.x0 - 0.5 * g.size <= mc <= g.x1 + 0.5 * g.size):
        return line
    return None


def _hinted_letter(base: Glyph, mark: str, skip: list[int]) -> tuple[int, int] | None:
    """(letter index, hint position) where the PDF's ToUnicode text places `mark`, skipping
    hint positions already used by another drawn mark."""
    if not mark or not base.hint or len([c for c in base.text if not is_mark(c)]) < 2:
        return None
    letter = -1
    for pos, ch in enumerate(base.hint):
        if is_mark(ch):
            if ch == mark[0] and letter >= 0 and pos not in skip:
                return letter, pos
        else:
            letter += 1
    return None


def _unit(g: Glyph, sup: bool, marks: list[tuple[int, Glyph]] | None) -> Unit:
    text = g.text
    mark_glyphs: list[Glyph] = []
    if marks:
        # Insert marks after their letter (and after marks already there), right to left.
        pieces = list(text)
        inserts: dict[int, str] = {}
        own = [c for c in text if is_mark(c)]
        for idx, m in marks:
            mark_glyphs.append(m)
            # ToUnicode may already carry some of this mark's characters (a glyph the font
            # cannot identify keeps its text, marks included): add only what is new, so a
            # drawn shadda-fatha on نَ gives نَّ, not نََّ.
            new = ""
            for c in m.text:
                if c in own:
                    own.remove(c)
                else:
                    new += c
            if new:
                inserts[idx] = inserts.get(idx, "") + new
        text = "".join(ch + inserts.get(i, "") for i, ch in enumerate(pieces))
    return Unit(g, text, text_class(g.text), sup, mark_glyphs)


def visual_units(line: Line, attached: dict[int, list[tuple[int, Glyph]]],
                 removed: list[Glyph] | None = None) -> list[Unit]:
    """Units of a line in left-to-right visual order, with implicit spaces made explicit.
    Space glyphs found invisible are left out, and appended to `removed`."""
    # Zero-width glyphs sharing an edge with a wide one sit at its left boundary: x1 breaks ties.
    # So do thin spaces a hair inside it (آپ پر: the space starts 0.1 pt right of the edge of پ).
    def left(g: Glyph) -> float:
        thin = g.text.isspace() and g.x1 - g.x0 < 0.05 * g.size
        return g.x0 - 0.01 * g.size if thin else g.x0

    gl = sorted(line.glyphs, key=lambda g: (round(left(g), 1), g.x1, g.seq))
    # Producers that draw real space glyphs never need gap-based spaces; Nastaleeq glyph boxes
    # leave gaps inside words, so guessing there would split words.
    implicit = not any(g.text.isspace() for g in gl)
    keep = [not _invisible_space(gl, i) for i in range(len(gl))]
    if removed is not None:
        removed.extend(g for g, k in zip(gl, keep, strict=True) if not k)
    gl = [g for g, k in zip(gl, keep, strict=True) if k]
    out: list[Unit] = []
    prev: Glyph | None = None
    for g in gl:
        if implicit and prev is not None and not g.text.isspace() and not prev.text.isspace():
            gap = g.x0 - prev.x1
            if gap > 0.25 * min(g.size, prev.size):
                out.append(Unit(None, " ", NEUTRAL))
        out.append(_unit(g, id(g) in line.sup, attached.get(id(g))))
        prev = g
    return out


def _invisible_space(gl: list[Glyph], i: int) -> bool:
    """A space glyph that occupies no visible room: the next glyph is drawn on top of it
    (Urdu typists' habit of spacing after non-joining letters, e.g. اُ سے; Word's kerning of a
    final ن back over a space typed after و), or a zero-width separator inside a number (۴ ۰)."""
    g = gl[i]
    if not g.text.isspace():
        return False
    width = g.x1 - g.x0
    if width > 0.07 * g.size:  # AlQalam's Quran space is 0.099, the thin ones of Urdu fonts 0.04 at most
        # gl is sorted by x0: only neighbours within a few places can start on the space
        lo, hi = max(0, i - 8), min(len(gl), i + 9)
        for h in gl[lo:hi]:
            if h.note == "dot" or h.text.isspace() or all_marks(h.text):
                continue
            if g.x0 - 0.05 * width <= h.x0 < g.x0 + 0.3 * width:
                return True
            # a letter on the same baseline whose box spans the whole space: no room of its own.
            # (Partial overlap is ordinary kerning next to a real, visible gap.)
            if (abs(h.baseline - g.baseline) <= 0.3 * g.size
                    and h.x0 <= g.x0 + 0.1 * width and h.x1 >= g.x1 - 0.1 * width):
                return True
    if width <= 0.1 * g.size and 0 < i < len(gl) - 1:
        return text_class(gl[i - 1].text) == NUM and text_class(gl[i + 1].text) == NUM
    return False


def mirror_unmapped(units: list[Unit], shape=None, rtl: bool = False) -> None:
    """Brackets the PDF maps to a blank are read from the font, which knows only the shape: in
    right-to-left text the shape « is the character ». Word's own mappings are already logical,
    so only these need turning, and only between right-to-left letters. PrimoPDF maps every
    bracket to its shape: `shape(font, glyph id)`, the character the font names, tells the two apart.
    A line of digits and brackets alone is right-to-left text where its paragraph is (`rtl`)."""
    arabic = any(v.cls == RTL for v in units) or rtl and not any(v.cls == LTR for v in units)
    for i, u in enumerate(units):
        if u.glyph is None or mirror(u.text) == u.text:
            continue
        if u.glyph.hint.strip() and (shape is None or shape(u.glyph.font, u.glyph.gid) != u.text):
            continue
        sides = (reversed(units[:i]), units[i + 1:])
        near = {next((v.cls for v in side if v.cls in (RTL, LTR)), RTL) for side in sides}
        if near == {RTL} and arabic:
            u.text = mirror(u.text)


def _quran_run_start(units: list[Unit], i: int) -> bool:
    """Whether a closing ﴾ at i is the left end of a verse: the next unit but spaces is Arabic."""
    if units[i].text != "\ufd3e":
        return False
    return next((u.cls == RTL for u in units[i + 1:] if not u.is_space), False)


def to_logical(units: list[Unit], rtl: bool) -> list[Unit]:
    """Inverse bidi for one line: visual left-to-right units -> logical order."""
    if not rtl:
        out: list[Unit] = []
        i = 0
        while i < len(units):
            # Unlike ( ) and « », the Quran brackets have no mirrored form: around a verse in a
            # left-to-right paragraph they belong to the verse, ﴾ at its left end and ﴿ at its right.
            if units[i].cls != RTL and not _quran_run_start(units, i):
                out.append(units[i])
                i += 1
                continue
            j, last = i, i
            while j < len(units) and units[j].cls != LTR:
                if units[j].cls == RTL:
                    last = j
                j += 1
            k = last + 1
            while k < len(units) and units[k].is_space:
                k += 1
            if k < len(units) and units[k].text == "\ufd3f":
                last = k
            out.extend(to_logical(units[i : last + 1], rtl=True))
            i = last + 1
        return out

    seq = units[::-1]
    out = []
    i = 0
    while i < len(seq):
        u = seq[i]
        if u.cls in (LTR, NUM):
            j, last, has_latin = i, i, False
            while j < len(seq) and seq[j].cls != RTL:
                if seq[j].cls in (LTR, NUM):
                    last = j
                    has_latin |= seq[j].cls == LTR
                j += 1
            # A pure number: join only across tight separators (7/311, 2.5). Not a hyphen: after Arabic
            # letters Unicode's rules, and Word, print ٣١-٣٢ and 31-32 with 31 on the right.
            if not has_latin:
                last = i
                while last + 1 < len(seq):
                    nxt = seq[last + 1]
                    if nxt.cls == NUM:
                        last += 1
                    elif (nxt.text in NUMBER_JOINERS and last + 2 < len(seq) and seq[last + 2].cls == NUM
                            and nxt.text != "-"):
                        last += 2
                    else:
                        break
            out.extend(seq[i : last + 1][::-1])
            i = last + 1
            continue
        # No bracket mirroring: Word and Quartz map mirrored glyphs to the logical character.
        out.append(u)
        i += 1
    return out
