"""Round-trip verification: re-shape extracted text with the PDF's own font and compare it with
what the PDF actually draws, glyph for glyph, in order and in place.

A word *verifies exactly* when HarfBuzz, given our logical text and the font, produces

  1. the same letter glyphs, in the same left-to-right order (ordered by where each is drawn);
  2. the same mark glyphs on each letter. Which letter a PDF mark belongs to is read from the
     content stream, not from our layout: Word and macOS draw every mark immediately before its
     letter. A mark drawn before a glyph that is not part of the word is a stray: our text put
     it on the wrong letter;
  3. every mark at the same offset from its letter, within a small tolerance. That separates
     the letters *inside* a ligature: a mark on the wrong component sits elsewhere.

Where Word and HarfBuzz legitimately choose different glyphs (an optional ligature, shadda+fatha
as one glyph or two), the word may still verify *by spelling*: the letters each glyph stands for,
read from the font itself, in drawing order, and the same marks, with no stray marks.

Every run of letters is counted: exact, spelled, failed, or unverifiable (no usable font). A
glyph the font identifies as letters is always part of a word, whatever text we gave it, so a
lost ligature cannot hide as a "space" or a bare mark.
"""

from __future__ import annotations

import unicodedata
from collections import Counter
from dataclasses import dataclass

import uharfbuzz as hb

from .fonts import FontRegistry
from .layout import Unit
from .model import Glyph
from .text import LTR, RTL, is_mark, text_class

_URDU = set("ٹڈڑںہےۓیۃگچپژک")
# Which letter of a ligature glyph carries a mark is told by position: the PDF's mark must sit
# nearer the anchor of the component our text puts it on than to any other component's anchor.
# (Absolute agreement is not required: Word nudges marks away from dots, up to ~0.15 em, while
# 93% of marks match HarfBuzz within 0.02 em.) Where the font has no ligature anchors, this is
# the largest offset accepted between the PDF's mark and HarfBuzz's.
MARK_TOLERANCE = 0.16
_SAME_ANCHOR = 0.02  # em: components whose anchors are this close cannot be told apart

STATUSES = ("exact", "spelled", "failed", "unverifiable")


@dataclass(slots=True)
class Check:
    status: str
    reason: str = ""

    @property
    def verified(self) -> bool:
        return self.status in ("exact", "spelled")


# --- which glyphs form a word ------------------------------------------------------------------


def _letters_script(chars: str) -> str | None:
    for c in chars:
        if is_mark(c) or c == "\u0640":
            continue
        cat = unicodedata.category(c)
        if cat[0] != "L":
            continue
        cls = text_class(c)
        if cls == RTL:
            return "rtl"
        if cls == LTR:
            return "ltr"
    return None


def unit_script(u: Unit, fonts: FontRegistry) -> str | None:
    """'rtl' / 'ltr' for a letter glyph, 'mark' for a mark glyph, None for anything else (space,
    punctuation, digits). The font decides first: a glyph it identifies as letters belongs to a
    word even if ToUnicode called it a space."""
    g = u.glyph
    if g is None or g.note == "symbol":
        return None
    if fonts.is_mark(g):
        return "mark"
    made_of = fonts.glyph_chars(g.font, g.gid)
    script = _letters_script(made_of) if made_of else None
    return script or _letters_script(u.text)


def verification_runs(units: list[Unit], fonts: FontRegistry) -> list[tuple[list[Unit], str]]:
    """Visual runs of letter glyphs of one font and script: what a shaper produced as one word."""
    runs: list[tuple[list[Unit], str]] = []
    cur: list[Unit] = []
    script = ""

    def flush() -> None:
        nonlocal cur
        if cur:
            runs.append((cur, script or "rtl"))
        cur = []

    for u in units:
        s = unit_script(u, fonts)
        if s is None:
            flush()
            continue
        if s == "mark":  # a mark with no letter of its own: part of whatever word it sits in
            if cur and cur[-1].glyph.font != u.glyph.font:
                flush()
            if not cur:
                script = "rtl"
            cur.append(u)
            continue
        if cur and (cur[-1].glyph.font != u.glyph.font or (script and script != s)):
            flush()
        if not cur or not script:
            script = s
        cur.append(u)
    flush()
    # a run that is only marks is not a word
    return [(r, s) for r, s in runs if any(unit_script(u, fonts) != "mark" for u in r)]


@dataclass(slots=True)
class Ownership:
    """Which letter carries each mark, as the content stream says: producers draw a mark
    immediately before its letter. Independent of where our layout attached the mark."""

    owner: dict[int, int]  # id(mark glyph) -> id(letter glyph)
    owned: dict[int, list[Glyph]]  # id(letter glyph) -> its mark glyphs


def mark_owners(units: list[Unit], fonts: FontRegistry) -> Ownership:
    stream: list[Glyph] = []
    for u in units:
        if u.glyph is not None:
            stream.append(u.glyph)
            stream.extend(u.mark_glyphs)
    stream.sort(key=lambda g: g.seq)
    own = Ownership({}, {})
    pending: list[Glyph] = []
    for g in stream:
        if fonts.is_mark(g):
            pending.append(g)
            continue
        for m in pending:
            own.owner[id(m)] = id(g)
        if pending:
            own.owned[id(g)] = pending
        pending = []
    return own


# --- the check -----------------------------------------------------------------------------------


@dataclass(slots=True)
class _Token:
    base: int  # glyph id
    x: float  # position of the letter, em
    y: float
    marks: list[tuple[int, float, float, str]]  # (glyph id, x, y in em, text)

    @property
    def sig(self) -> tuple:
        return tuple(sorted(m[0] for m in self.marks)), self.base


def _shape(font: hb.Font, text: str, script: str, features: dict | None = None):
    buf = hb.Buffer()
    buf.add_str(text)
    if script == "rtl":
        buf.direction, buf.script = "rtl", "Arab"
        buf.language = "ur" if any(c in _URDU for c in text) else "ar"
    else:
        buf.direction = "ltr"
        buf.guess_segment_properties()
    hb.shape(font, buf, features or {})
    return buf.glyph_infos, buf.glyph_positions


def _hb_tokens(font, infos, positions, is_mark, skip: set[int]) -> list[_Token] | None:
    upem = font.face.upem
    tokens: list[_Token] = []
    pending: list[tuple[int, float, float]] = []
    x = 0
    for info, pos in zip(infos, positions, strict=True):
        gid = info.codepoint
        if gid not in skip:
            gx, gy = (x + pos.x_offset) / upem, pos.y_offset / upem
            if is_mark(gid):
                pending.append((gid, gx, gy, ""))
            else:
                tokens.append(_Token(gid, gx, gy, pending))
                pending = []
        x += pos.x_advance
    if pending:  # a mark after the last letter: shapers put marks before their letter in RTL
        if not tokens:
            return None
        tokens[-1].marks.extend(pending)
    # The shaper's output is already in visual order. (Its x positions are not trusted for
    # ordering: a bank font rebuilt from subsets has zero advances for glyphs no subset kept.)
    return tokens


def _pdf_tokens(run: list[Unit], owners: Ownership, fonts: FontRegistry,
                skip: set[int]) -> tuple[list[_Token], list[Glyph]]:
    """Letters of the run with the marks the content stream gives them (wherever our layout
    attached those marks), plus stray marks: marks our text put in this word whose letter is
    outside it."""
    glyphs = [g for u in run for g in [u.glyph, *u.mark_glyphs] if g.gid not in skip]
    bases = [g for g in glyphs if not fonts.is_mark(g)]
    base_ids = {id(b) for b in bases}
    stray = [m for m in glyphs if fonts.is_mark(m) and owners.owner.get(id(m)) not in base_ids]
    owned = {id(b): [m for m in owners.owned.get(id(b), []) if m.gid not in skip] for b in bases}
    tokens = []
    for b in sorted(bases, key=lambda g: (g.ox, g.seq)):  # drawn left to right
        s = b.size or 1.0
        tokens.append(_Token(b.gid, b.ox / s, -b.baseline / s,
                             [(m.gid, m.ox / s, -m.baseline / s, m.text) for m in owned.get(id(b), [])]))
    return tokens, stray


def _marks_placed(pdf: list[_Token], ours: list[_Token], fonts: FontRegistry, font_name: str) -> bool:
    """Every mark sits on the letter our text gives it. Tokens must have equal signatures, so
    each mark is already proven to belong to the right glyph (by the content stream); on a
    ligature glyph, position decides the component."""
    for p, h in zip(pdf, ours, strict=True):
        if not p.marks:
            continue
        made_of = fonts.glyph_chars(font_name, p.base) or ""
        letters = "".join(c for c in made_of if not is_mark(c))
        left = list(h.marks)
        for gid, mx, _my, text in p.marks:
            dx = mx - p.x
            j = min((k for k, m in enumerate(left) if m[0] == gid), key=lambda k: abs((left[k][1] - h.x) - dx))
            ours_dx = left.pop(j)[1] - h.x
            if len(letters) < 2:
                continue  # one letter: the stream already proved the mark is on it
            mark_text = fonts.glyph_chars(font_name, gid) or text
            offsets = fonts.component_offsets(font_name, p.base, gid, letters, mark_text) if mark_text else None
            if not offsets:
                if abs(dx - ours_dx) > MARK_TOLERANCE:
                    return False
                continue
            nearest = min((off for _, off in offsets), key=lambda off: abs(off - dx))
            if abs(nearest - ours_dx) > _SAME_ANCHOR:
                return False
    return True


def _spelling(fonts: FontRegistry, font_name: str, tokens: list[_Token],
              fallback: dict[int, str], rtl: bool) -> tuple[str, Counter] | None:
    """(letters in reading order, multiset of marks) that the glyphs stand for, from the font;
    for a glyph the font cannot spell, from `fallback` (the PDF's own ToUnicode text).
    Tokens are in visual order; a ligature spells its own letters in reading order."""
    letters, marks = [], Counter()
    dotted = fonts.dotted_letters(font_name)
    for t in (reversed(tokens) if rtl else tokens):
        gids = [t.base, *(m[0] for m in t.marks)]
        if dotted and t.base in dotted.shapes:
            letter, used = dotted.compose(t.base, gids[1:], fallback.get(t.base, ""))
            if letter is None:
                return None
            for c in unicodedata.normalize("NFD", letter):
                marks.update(c) if is_mark(c) else letters.append(c)
            gids = [g for k, g in enumerate(gids[1:]) if k not in used]
        for gid in gids:
            text = fonts.glyph_chars(font_name, gid)
            if text is None:
                text = fallback.get(gid)
            if text is None:
                return None
            for c in unicodedata.normalize("NFD", text):  # ۂ = ہ + ٔ, however a font names it
                if is_mark(c):
                    marks[c] += 1
                else:
                    letters.append(c)
    return "".join(letters), marks


def check_run(run: list[Unit], script: str, owners: Ownership, fonts: FontRegistry) -> Check:
    font_name = run[0].glyph.font
    font = fonts.hb_font(font_name)
    if font is None:
        return Check("unverifiable", "no shaping font")
    ordered = run if script == "ltr" else list(reversed(run))  # visual -> logical
    text = unicodedata.normalize("NFC", "".join(u.text for u in ordered))
    if not text.strip():
        return Check("failed", "letter glyphs with no text")
    tatweel = font.get_nominal_glyph(0x0640)
    skip = {tatweel} if tatweel else set()
    dotted = fonts.dotted_letters(font_name)
    if dotted:
        skip |= dotted.spacers
    pdf, stray = _pdf_tokens(run, owners, fonts, skip)
    if stray:
        return Check("failed", "stray mark")

    def gid_is_mark(gid: int) -> bool:
        return fonts.is_mark_gid(font_name, gid)

    # What the PDF itself says an unspellable glyph is: ToUnicode for letters; for a mark glyph
    # (macOS shapes with its own tables) the mark it consistently maps to.
    tounicode = {u.glyph.gid: unicodedata.normalize("NFKC", u.glyph.hint) for u in run if u.glyph.hint.strip()}
    tounicode.update({m.gid: m.text for u in run for m in u.mark_glyphs if all(is_mark(c) for c in m.text)})
    feature_sets = [None] if script == "rtl" else [None, {"liga": False, "clig": False}]
    result: Check | None = None
    for features in feature_sets:
        infos, positions = _shape(font, text, script, features)
        if any(i.codepoint == 0 for i in infos):
            result = result or Check("unverifiable", "font cannot shape the text")
            continue
        ours = _hb_tokens(font, infos, positions, gid_is_mark, skip)
        if ours is None:
            result = result or Check("failed", "marks without a letter")
            continue
        if [t.sig for t in pdf] == [t.sig for t in ours]:
            if _marks_placed(pdf, ours, fonts, font_name):
                return Check("exact")
            result = Check("failed", "mark position")
            continue
        if sorted(t.sig for t in pdf) == sorted(t.sig for t in ours):
            result = Check("failed", "order")
            continue
        # Different glyph choices (optional ligatures, combined marks): compare what the glyphs
        # spell, read from the font, letters in drawing order.
        if script == "rtl" and any(fonts.glyph_chars(font_name, t.base) is None for t in pdf):
            # Only ToUnicode names this glyph, and our text came from there: agreeing with it
            # proves nothing. (كا recorded as كَ used to pass this way.)
            result = result or Check("unverifiable", "only ToUnicode names a glyph")
            continue
        a = _spelling(fonts, font_name, pdf, tounicode, script == "rtl")
        b = _spelling(fonts, font_name, ours, {}, script == "rtl")
        if a is None or b is None:
            result = result or Check("unverifiable", "font cannot spell its glyphs")
            continue
        if a == b:
            return Check("spelled")
        if result is None or result.status == "unverifiable":
            result = Check("failed", "glyphs")
    return result or Check("failed", "glyphs")


# Letters a Nastaleeq font draws with one and the same glyph, so ToUnicode keeps whichever was
# met first in the book: Urdu's own letter is the right reading in an Urdu typeface.
_URDU_LETTERS = {"ك": "ک", "ي": "ی", "ى": "ی", "ه": "ہ"}


def urdu_letters(run: list[Unit], owners: Ownership, fonts: FontRegistry) -> int:
    """In a Nastaleeq font, write Arabic كيىه as Urdu کیہ (كي -> کی), but only where the font
    draws exactly the PDF's glyphs from the Urdu letters: a yeh printed with dots stays ي.
    Returns the number of glyphs changed."""
    if fonts.dotted_letters(run[0].glyph.font) is None:
        return 0
    found = {c for u in run for c in u.text if c in _URDU_LETTERS}
    if not found:
        return 0
    changed = 0
    for letters in ([found] if len(found) == 1 else [found, *({c} for c in sorted(found))]):
        table = str.maketrans({c: _URDU_LETTERS[c] for c in letters})
        before = [u.text for u in run]
        for u in run:
            u.text = u.text.translate(table)
        n = sum(a != u.text for a, u in zip(before, run, strict=True))
        if n and check_run(run, "rtl", owners, fonts).status == "exact":
            changed += n
            if letters == found:
                break
        else:
            for a, u in zip(before, run, strict=True):
                u.text = a
    return changed


def repair_word(word: list[Unit], fonts: FontRegistry) -> bool:
    """Replace a non-verifying word by the one dictionary word that draws exactly its glyphs.

    Only words without diacritic glyphs are considered (the word list has no harakat), and only
    when the PDF's own letters survive inside the replacement (see lexicon.Lexicon.resolve).
    """
    if not word or word[0].glyph is None or any(m.note != "dot" for u in word for m in u.mark_glyphs):
        return False
    if any(fonts.is_mark(u.glyph) for u in word):
        return False
    lex = fonts.lexicon(word[0].glyph.font)
    if lex is None:
        return False
    current = "".join(u.text for u in reversed(word))
    fixed = lex.resolve([g.gid for u in word for g in (u.glyph, *u.mark_glyphs)], current)
    if fixed is None or fixed == current:
        return False
    # visual order: the rightmost unit is the first in logical order; it carries the word
    word[-1].text = fixed
    for u in word[:-1]:
        u.text = ""
    return True
