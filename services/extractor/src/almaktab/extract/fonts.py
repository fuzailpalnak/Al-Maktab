"""Access to the fonts embedded in a PDF: HarfBuzz fonts for verification, and glyph identity.

PDF producers sometimes write a wrong ToUnicode entry: Word maps harakat (uni064F, uni0651),
mark ligatures (uniFC5E) and justification tatweel (uni0640) to U+0020. The font itself still
knows what each glyph is, through its cmap and its glyph names, so we ask the font.
"""

from __future__ import annotations

import hashlib
import io
import logging
import re
import unicodedata

import pymupdf
import uharfbuzz as hb
from fontTools.ttLib import TTFont

from .text import mirror, to_search

log = logging.getLogger(__name__)
_NAME_NORM = re.compile(r"[^a-z0-9]")
_UNI = re.compile(r"^uni((?:[0-9A-F]{4})+)(?:\..*)?$")
_U = re.compile(r"^u([0-9A-F]{4,6})(?:\..*)?$")
SPACE_NAMES = {"space", "nbspace", "uni00A0", "uni0020", "uni2000", "uni2001", "uni2002", "uni2003",
               "uni2004", "uni2005", "uni2006", "uni2007", "uni2008", "uni2009", "uni200A", "uni202F",
               "uni205F", "uni3000"}

# What a mis-mapped "space" glyph really is.
SPACE, DROP = " ", ""
UNKNOWN_GLYPH = 1 << 17  # added to a glyph id the bank's build of the font has no counterpart for


def norm_font_name(name: str) -> str:
    return _NAME_NORM.sub("", name.split("+")[-1].lower())


class FontRegistry:
    """Per-document lazy cache of embedded fonts, keyed by normalised font name."""

    def __init__(self, doc: pymupdf.Document):
        self._doc = doc
        self._xrefs: dict[str, list[tuple[int, str]]] = {}
        self._buf: dict[str, bytes | None] = {}
        self._hb: dict[str, hb.Font | None] = {}
        self._renumbered: dict[str, dict[int, int]] = {}
        self._symbols: dict[tuple[str, int], str | None] = {}
        self._names: dict[str, tuple[list[str], dict[int, int]] | None] = {}
        self._seen_pages: set[int] = set()
        self._repairs: dict[tuple, str] = {}
        self._matches: dict[str, tuple[object, set[int]]] = {}
        self._anchor: dict[tuple, list | None] = {}
        self._ligpos: dict[str, tuple | None] = {}
        self._page_fonts: dict[int, dict[str, list[int]]] = {}
        self._adv: dict[int, list[int] | None] = {}
        self._chars: dict[tuple, str | None] = {}
        self._gsub: dict[str, tuple[dict[str, str], dict[str, list[str]], dict[str, int]] | None] = {}
        self._dotted: dict[str, object] = {}
        self._mark_class: dict[tuple[str, int], bool | None] = {}
        self._unshaped: dict[str, bool] = {}
        self._drawn: dict[str, _Drawings | None] = {}

    def register_page(self, pno: int) -> None:
        if pno in self._seen_pages:
            return
        self._seen_pages.add(pno)
        page = self._page_fonts.setdefault(pno, {})
        for xref, _ext, ftype, basefont, *_ in self._doc.get_page_fonts(pno):
            norm = norm_font_name(basefont)
            entries = self._xrefs.setdefault(norm, [])
            if all(x != xref for x, _ in entries):
                entries.append((xref, ftype))
            # composite (Type0) fonts carry the Arabic glyphs: list them first
            lst = page.setdefault(norm, [])
            if xref not in lst:
                lst.insert(0, xref) if ftype == "Type0" else lst.append(xref)

    def key(self, font_name: str) -> str:
        """Cache key for a font: 'name#xref' names one embedded font object exactly."""
        name, _, xref = font_name.partition("#")
        return f"{norm_font_name(name)}#{xref}" if xref else norm_font_name(name)

    def font_for(self, pno: int, span_font: str, gids: list[int]) -> str:
        """The exact embedded font a span was drawn with, as 'name#xref'. PDFs (macOS exports
        especially) embed a fresh subset per page, sometimes of different builds under one name;
        glyph ids only mean something against the right one."""
        self.register_page(pno)
        norm = norm_font_name(span_font)
        on_page = self._page_fonts.get(pno, {})
        cands = on_page.get(norm, [])
        if not cands and len(span_font) >= 20:
            # MuPDF truncates long names ("Jameel Noori Kasheeda,Italic" -> "...,It")
            longer = [n for n in on_page if n.startswith(norm)]
            cands = on_page[longer[0]] if len(longer) == 1 else []
        if not cands:
            return span_font
        if len(cands) > 1:
            def fits(xref: int) -> bool:
                adv = self._advances(xref)
                return adv is not None and all(0 <= g < len(adv) and adv[g] for g in gids if g >= 0)
            cands = [x for x in cands if fits(x)] or cands
        return f"{span_font}#{cands[0]}"

    def _advances(self, xref: int) -> list[int] | None:
        if xref not in self._adv:
            try:
                from .fontbank import advances, embedded_font

                buf = embedded_font(self._doc, xref)
                self._adv[xref] = advances(TTFont(io.BytesIO(buf), lazy=True)) if buf else None
            except Exception:  # noqa: BLE001
                self._adv[xref] = None
        return self._adv[xref]

    def _buffer(self, key: str) -> bytes | None:
        from .fontbank import embedded_font

        if key in self._buf:
            return self._buf[key]
        buf = None
        name, _, xref = key.partition("#")
        if xref:
            try:
                buf = embedded_font(self._doc, int(xref))
            except Exception:  # noqa: BLE001
                buf = None
            self._buf[key] = buf
            return buf
        key = name
        # Composite (Type0 / Identity-H) fonts carry the Arabic glyphs; try them first.
        for xref, _ in sorted(self._xrefs.get(key, []), key=lambda e: e[1] != "Type0"):
            try:
                buf = embedded_font(self._doc, xref)
            except Exception:  # noqa: BLE001 - an unreadable font only means "unknown"
                buf = None
            if buf:
                break
        self._buf[key] = buf
        return buf

    def hb_font(self, font_name: str) -> hb.Font | None:
        """A shaping-capable font: the font bank's copy of this exact version if there is one,
        else the embedded subset with its cmap rebuilt."""
        key = self.key(font_name)
        if key not in self._hb:
            buf = self._buffer(key)
            font = None
            if buf:
                font = _bank_font_for(self._match(key)[0])
                if font is None:
                    try:
                        font = hb.Font(hb.Face(self._with_full_cmap(key, buf)))
                    except Exception:  # noqa: BLE001
                        font = None
            self._hb[key] = font
        return self._hb[key]

    def lexicon(self, font_name: str):
        """The shaping lexicon built for this font's bank copy, if any."""
        entry = self._match(self.key(font_name))[0]
        if entry is None:
            return None
        if entry.file not in _LEXICONS:
            from .lexicon import Lexicon

            path = _bank().path(entry).with_suffix(".lexicon.tsv")
            letters = self.dotted_letters(font_name)
            _LEXICONS[entry.file] = (Lexicon(path, letters.spacers if letters else frozenset())
                                     if path.exists() else None)
        return _LEXICONS[entry.file]

    def dotted_letters(self, font_name: str):
        """The font's table of letters drawn as a dotless shape plus separate dots, if it has one
        (see dots.py)."""
        key = self.key(font_name)
        if key not in self._dotted:
            from .dots import DottedLetters

            entry = self._match(key)[0]
            if entry is None:
                self._dotted[key] = None
            else:
                if entry.file not in _DOTTED:
                    _DOTTED[entry.file] = DottedLetters.read(TTFont(_bank().path(entry), lazy=True))
                self._dotted[key] = _DOTTED[entry.file]
        return self._dotted[key]

    def bank_file(self, font_name: str) -> str | None:
        entry = self._match(self.key(font_name))[0]
        return entry.file if entry else None

    def same_font(self, a: str, b: str) -> bool:
        """Whether two names are one font: a PDF may embed several subsets of it, and draw a letter
        from one and its dots from another."""
        return a == b or (self.bank_file(a) is not None and self.bank_file(a) == self.bank_file(b))

    def unshaped(self, glyph) -> bool:
        """No shaping tables for this glyph's font, neither embedded nor in the bank."""
        key = self.key(glyph.font)
        if key not in self._unshaped:
            buf = self._buffer(key)
            self._unshaped[key] = (buf is not None and self._match(key)[0] is None
                                   and "GSUB" not in TTFont(io.BytesIO(buf), lazy=True))
        return self._unshaped[key]

    def _glyph_info(self, key: str) -> tuple[list[str], dict[int, int]] | None:
        if key not in self._names:
            buf = self._buffer(key)
            info = None
            if buf:
                try:
                    tt = TTFont(io.BytesIO(buf), lazy=True)
                    if _renamed_by_subsetter(tt) and (entry := self._match(key)[0]) is not None:
                        tt = TTFont(_bank().path(entry), lazy=True)  # same glyph numbers, real names
                    order = tt.getGlyphOrder()
                    rev: dict[int, int] = {}
                    cmap = tt.getBestCmap() or {}
                    index = {name: i for i, name in enumerate(order)}
                    for cp, name in cmap.items():
                        gid = index.get(name)
                        if gid is not None and gid not in rev:
                            rev[gid] = cp
                    # Bank fonts rebuilt from subsets lack characters no subset used. In a font that
                    # numbers its ASCII glyphs in code order, the gaps are no mystery ({ is 94).
                    ascii_shift = {cp - gid for gid, cp in rev.items() if 0x21 <= cp <= 0x7E}
                    if len(ascii_shift) == 1 and sum(0x21 <= cp <= 0x7E for cp in rev.values()) >= 10:
                        shift = ascii_shift.pop()
                        for cp in range(0x21, 0x7F):
                            rev.setdefault(cp - shift, cp)
                    info = (order, rev)
                except Exception:  # noqa: BLE001
                    info = None
            self._names[key] = info
        return self._names[key]

    def repair(self, font_name: str, gid: int, text: str, width: float) -> str:
        """The glyph's real text. Returns DROP for glyphs that carry no text (justification).

        Trust order: the PDF's ToUnicode, unless the embedded font identifies the glyph
        differently (Word writes wrong ToUnicode for some ligatures and harakat).
        """
        # width matters only for a nameless glyph mapped to a space (zero-width: drop it)
        key = (font_name, gid, text, text.isspace() and width < 0.5)
        hit = self._repairs.get(key)
        if hit is None:
            hit = self._repair(font_name, gid, text, width)
            self._repairs[key] = hit
        return hit

    def _repair(self, font_name: str, gid: int, text: str, width: float) -> str:
        """Decide a glyph's text. The PDF's ToUnicode is the default; the font overrules it
        only with evidence, strongest first:

        1. a diacritic glyph's own name (marks are never shared with letters);
        2. HarfBuzz clusters: shaping a reading with this very font shows exactly which
           characters this glyph covers. Applied to the PDF's own text it trims what ToUnicode
           over-claims (ﷲ for a glyph that draws لله, its alef drawn separately); applied to the
           font's reading (glyph name or GSUB decomposition) it fills in what ToUnicode lost
           (لِ for لِح, ک for کی);
        3. where the font cannot shape the letters at all, the glyph's name alone.
        """
        if text.isspace():
            return self.resolve_space(font_name, gid, width)
        if text in _SIGNS:
            return text  # one sign, one character: spelling it out would lose it
        # آ may arrive as ا + madda; the letter is one character everywhere below
        text = unicodedata.normalize("NFC", text)
        info = self._glyph_info(self.key(font_name))
        if self.untrusted(font_name, gid):
            # redrawn between font builds: only ToUnicode speaks for this glyph, and the embedded font's
            # own name where it completes a ligature ToUnicode has the first letter of (ت for تج)
            own = _from_name(info[0][gid]) if info and 0 <= gid < len(info[0]) else None
            own = _letters(unicodedata.normalize("NFKC", own)) if own else ""
            return own if len(own) > 1 and _letters(text) and _starts_alike(own, text) else text
        if info is None or gid < 0 or gid >= len(info[0]):
            return text
        if info[0][gid] in SPACE_NAMES:
            return " "  # the font's space glyph, whatever ToUnicode calls it (Word has mapped it to َ)
        named = self.drawn_text(font_name, gid) or _from_name(info[0][gid])
        from_name = named is not None
        if named is None:
            named = self._gsub_text(self.key(font_name), gid)
            if named is None:
                return text
        named = unicodedata.normalize("NFKC", named).replace(" ", "")
        if from_name and _letters(text) and not _starts_alike(named, text):
            # Quran typefaces reuse the numbers of presentation forms for their own shapes: AlQalam's
            # "بح" is an alef. Its substitution rules know what it is made from, and ToUnicode agrees.
            made_of = self._made_of(self.key(font_name), gid)
            if made_of and _starts_alike(made_of, text):
                named = made_of
        letters = "".join(c for c in named if not _is_mark(c))
        if named and not letters:
            # 1. A diacritic glyph is exactly what the font names it. ToUnicode sometimes calls
            #    it a letter (fatha -> ا) or adds marks drawn by other glyphs (kasra -> ِّ).
            # A GSUB ligature made only of mark glyphs (shadda+fathatan) is no shared letter shape
            # either; any other unnamed glyph's mark reading is too weak to overrule ToUnicode.
            return named if from_name or self._marks_ligature(font_name, gid) else text
        if _is_punctuation(named) and _is_arabic(text):
            # Word has mapped ! " « { to a letter or a mark (سُنَّةٌ! became سُنَّةٌل). Such a glyph was
            # typed in right-to-left text, where the shape { is the character }: mirror it, as
            # Word's correct mappings do.
            return mirror(named)
        if not letters or not all("\u0600" <= c <= "\u06ff" for c in letters):
            return text
        if letters == "\u0640":
            return DROP
        if self.drawn_text(font_name, gid):
            # read off the drawing itself: ToUnicode may only choose between ى and ی, ه and ہ
            own = _letters(text).replace(" ", "")
            return _own_marks(own if len(own) == len(letters) and to_search(own) == to_search(letters)
                              else letters, named)
        current = unicodedata.normalize("NFKC", text)
        have = "".join(c for c in current if not _is_mark(c))
        # `have` must hold letters: search folding erases a bare hamza and Arabic punctuation
        # (ء ، ؛), which made "nothing" equal to them and dropped the glyph.
        if have and to_search(letters) == to_search(have):
            # a shared glyph (ی/ى, 9/٩): the author's own letters are right. ToUnicode's marks
            # are not on the page unless the font says this glyph draws them itself (لیٰ): Word
            # maps a ligature to one occurrence's text, marks included; drawn marks are separate
            # glyphs.
            # (nor is a space: Word appends the next one to a ligature's text)
            return _own_marks(_as_drawn(_letters(text).replace(" ", ""), letters), named)
        # 2. clusters. The font names letters here, so a reading that covers no letter (ToUnicode
        #    calling the glyph a mark: د as fatha) cannot be what it draws.
        status, covered = self.coverage(font_name, current, gid)
        if status == "yes" and _letters(covered):
            return _own_marks(_letters(covered), named)
        filled = _interleave(letters, text) if have and len(letters) > len(have) else letters
        for reading in (filled, letters):
            status, covered = self.coverage(font_name, reading, gid)
            if status == "yes" and _letters(covered):
                return _own_marks(_letters(covered), named)
        # 3. shaping cannot reproduce the glyph from either reading (a font whose own rules
        #    differ, such as a Quran typeface, or a missing cmap entry): a Unicode glyph name
        #    (uniFC6A = بر) is still evidence; a GSUB guess is not.
        return _own_marks(_letters(filled), named) if from_name else text

    def drawn_text(self, font_name: str, gid: int) -> str | None:
        """What an unnamed glyph draws, read from its outline: a composite of named marks is those
        marks (shadda + fatha, which Word has mapped to ذ), and some ligatures are known by their
        drawing (outlines.py)."""
        key = self.key(font_name)
        if key not in self._drawn:
            buf = self._buffer(key)
            try:
                self._drawn[key] = _Drawings(buf) if buf else None
            except Exception:  # noqa: BLE001 - an unreadable font only means "unknown"
                self._drawn[key] = None
        drawings = self._drawn[key]
        return drawings.text(gid) if drawings else None

    def symbol_drawing(self, font_name: str, gid: int) -> str | None:
        """The phrase a symbol font's glyph draws, by its outline: some producers renumber the
        codes `decode_symbol` goes by, or leave them out."""
        from .fontbank import outline_hashes
        from .symbols import DRAWINGS, is_symbol_font

        if not is_symbol_font(font_name):
            return None
        key = (self.key(font_name), gid)
        if key not in self._symbols:
            buf = self._buffer(key[0])
            try:
                outline = outline_hashes(TTFont(io.BytesIO(buf), lazy=True), [gid]).get(gid) if buf else None
            except Exception:  # noqa: BLE001 - an unreadable font only means "unknown"
                outline = None
            self._symbols[key] = DRAWINGS.get(outline[:12]) if outline else None
        return self._symbols[key]

    def _marks_ligature(self, font_name: str, gid: int) -> bool:
        maps = self._gsub_maps(self.key(font_name))
        if maps is None or not 0 <= gid < len(maps[3]):
            return False
        comps = maps[1].get(maps[3][gid])
        return bool(comps) and all(
            (t := _from_name(c)) is not None and all(_is_mark(ch) for ch in t) for c in comps)

    def _match(self, key: str) -> tuple[object, set[int]]:
        """Bank match for one embedded font, computed once (hashing an 11 MB font per glyph
        was the single largest cost of extraction)."""
        if key not in self._matches:
            buf = self._buffer(key)
            self._matches[key] = _bank_match(buf) if buf else (None, set())
        return self._matches[key]

    def bank_gid(self, font_name: str, gid: int) -> int:
        """The glyph's number in the font we read it with. That is the embedded font's own number,
        except where the bank holds another build of the font: then it is the same drawing there
        (or a number beyond any font for a glyph the bank does not know)."""
        key = self.key(font_name)
        if key not in self._renumbered:
            self._renumbered[key] = {}
            buf = self._buffer(key)
            name, _, xref = key.partition("#")
            if buf and xref and self._match(key)[0] is None and "GSUB" not in TTFont(io.BytesIO(buf), lazy=True):
                entry, table = _bank_renumbered(buf, name)
                if entry is not None:
                    self._renumbered[key] = table
                    self._buf[key] = _bank().path(entry).read_bytes()
                    self._matches[key] = (entry, set())
        table = self._renumbered[key]
        return table.get(gid, UNKNOWN_GLYPH + gid) if table and gid >= 0 else gid

    def anchors(self, font_name: str):
        """Attachment points of the font's bank copy (see anchors.py), if it has any."""
        from .anchors import Anchors

        entry = self._match(self.key(font_name))[0]
        if entry is None:
            return None
        if entry.file not in _ANCHORS:
            _ANCHORS[entry.file] = Anchors.read(TTFont(_bank().path(entry), lazy=True))
        return _ANCHORS[entry.file]

    def shape_char(self, font_name: str, gid: int) -> str | None:
        """The character the font's own map gives a glyph: for a bracket, the shape it has."""
        info = self._glyph_info(self.key(font_name))
        cp = info[1].get(gid) if info else None
        return chr(cp) if cp else None

    def is_space(self, font_name: str, gid: int) -> bool:
        """The font's own space glyph, however thin (Alvi Nastaleeq's is 0.04 em)."""
        info = self._glyph_info(self.key(font_name))
        return info is not None and 0 <= gid < len(info[0]) and (
            info[0][gid] in SPACE_NAMES or chr(info[1].get(gid, 0)).isspace())

    def untrusted(self, font_name: str, gid: int) -> bool:
        return gid in self._match(self.key(font_name))[1]

    def glyph_chars(self, font_name: str, gid: int) -> str | None:
        """The characters a glyph stands for, from the font alone (no ToUnicode): a ligature's
        components first (GSUB), then its Unicode name, then the glyph it was substituted from.
        None when the font does not say."""
        key = (self.key(font_name), gid)
        if key in self._chars:
            return self._chars[key]
        if self.untrusted(font_name, gid):
            self._chars[key] = None
            return None
        out = self.drawn_text(font_name, gid)
        maps = self._gsub_maps(key[0]) if out is None else None
        if maps is not None and 0 <= gid < len(maps[3]):
            single, liga, cmap, order = maps

            def walk(name: str, depth: int) -> str | None:
                if depth > 8:
                    return None
                if name in liga:  # what the glyph is made of beats what it is called
                    parts = [walk(c, depth + 1) for c in liga[name]]
                    return None if any(p is None for p in parts) else "".join(parts)
                if name in cmap:
                    return chr(cmap[name])
                decoded = _from_name(name)
                if decoded is not None:
                    return decoded
                if name in single:
                    return walk(single[name], depth + 1)
                return None

            text = walk(order[gid], 0)
            if text is not None:
                out = unicodedata.normalize("NFKC", text).replace(" ", "").replace("\u0640", "")
        self._chars[key] = out
        return out

    def is_mark_gid(self, font_name: str, gid: int) -> bool | None:
        """Whether the font classes this glyph as a mark (GDEF), or, without GDEF, whether the
        characters the font says it draws are all marks. None when the font does not say."""
        key = (self.key(font_name), gid)
        if key not in self._mark_class:
            verdict = None
            font = self.hb_font(font_name)
            dotted = self.dotted_letters(font_name)
            if dotted and gid in dotted.dot_class:
                verdict = True  # part of a letter, whatever GDEF calls it
            elif font is not None and font.face.has_layout_glyph_classes:
                verdict = font.face.get_layout_glyph_class(gid) == hb.OTLayoutGlyphClass.MARK
            else:
                chars = self.glyph_chars(font_name, gid)
                if chars:
                    verdict = all(_is_mark(c) for c in chars)
            self._mark_class[key] = verdict
        return self._mark_class[key]

    def is_mark(self, glyph) -> bool:
        """Mark or letter: the font's word first, else the glyph's text."""
        verdict = self.is_mark_gid(glyph.font, glyph.gid)
        if verdict is None:
            return bool(glyph.text) and all(_is_mark(c) for c in glyph.text)
        return verdict

    def mark_component(self, base, mark) -> int | None:
        """Which letter of a ligature glyph carries this mark, from the font's own anchors.

        The font's GPOS gives each letter inside a ligature its own anchor. Shape the ligature's
        letters with the mark placed on each letter in turn, note where HarfBuzz puts the mark
        relative to the ligature, and pick the letter whose position matches the PDF's (within
        0.15 em). None when the font cannot tell (then position or the ToUnicode hint decides).
        """
        letters = [c for c in base.text if not _is_mark(c)]
        if len(letters) < 2 or not mark.text or base.font != mark.font:
            return None
        key = (self.key(base.font), base.gid, mark.gid, "".join(letters), mark.text)
        if key not in self._anchor:
            self._anchor[key] = self._component_offsets(base.font, base.gid, mark.gid, letters, mark.text)
        offsets = self._anchor[key]
        if not offsets:
            return None
        rel = (mark.x0 - base.x0) / base.size  # PDF: mark origin relative to ligature, in em
        best = min(offsets, key=lambda io: abs(io[1] - rel))
        if abs(best[1] - rel) > 0.15:
            return None
        if sum(1 for _, off in offsets if abs(off - best[1]) < 0.02) > 1:
            return None  # two letters share the anchor: the font cannot tell them apart
        return best[0]

    def component_offsets(self, font_name: str, base_gid: int, mark_gid: int, letters: str,
                          mark_text: str) -> list[tuple[int, float]] | None:
        """[(component index, mark x - ligature x in em)] for a mark on each letter of a
        ligature glyph, from the font's anchors; None when the font cannot tell."""
        key = (self.key(font_name), base_gid, mark_gid, letters, mark_text)
        if key not in self._anchor:
            self._anchor[key] = self._component_offsets(font_name, base_gid, mark_gid, list(letters), mark_text)
        return self._anchor[key]

    def _ligature_anchors(self, key: str):
        """GPOS MarkToLigature, read directly: mark glyph -> (class, anchor x) and ligature
        glyph -> per component {class: anchor x}. Shapers position marks on ligatures from
        exactly these numbers; we need them even where HarfBuzz will not form the ligature."""
        if key in self._ligpos:
            return self._ligpos[key]
        result = None
        buf = self._buffer(key)
        if buf:
            entry = self._match(key)[0]
            if entry is not None:
                buf = _bank().path(entry).read_bytes()
            try:
                tt = TTFont(io.BytesIO(buf), lazy=True)
                marks: dict[str, tuple[int, int]] = {}
                ligs: dict[str, list[dict[int, int]]] = {}
                if "GPOS" in tt:
                    for lookup in tt["GPOS"].table.LookupList.Lookup:
                        for st in lookup.SubTable:
                            kind = lookup.LookupType
                            if kind == 9:
                                st, kind = st.ExtSubTable, st.ExtensionLookupType
                            if kind != 5:
                                continue
                            for g, rec in zip(st.MarkCoverage.glyphs, st.MarkArray.MarkRecord, strict=True):
                                marks.setdefault(g, (rec.Class, rec.MarkAnchor.XCoordinate))
                            for g, attach in zip(st.LigatureCoverage.glyphs,
                                                 st.LigatureArray.LigatureAttach, strict=True):
                                comps = ligs.setdefault(g, [{} for _ in attach.ComponentRecord])
                                for ci, comp in enumerate(attach.ComponentRecord):
                                    for cls, anchor in enumerate(comp.LigatureAnchor):
                                        if anchor is not None and ci < len(comps):
                                            comps[ci].setdefault(cls, anchor.XCoordinate)
                result = (marks, ligs, tt.getGlyphOrder(), tt["head"].unitsPerEm)
            except Exception:  # noqa: BLE001 - no usable GPOS: placement falls back
                result = None
        self._ligpos[key] = result
        return result

    def _component_offsets(self, font_name, base_gid, mark_gid, letters, mark_text):
        key = self.key(font_name)
        info = self._glyph_info(key)
        names = info[0] if info else None
        sources = [self._ligature_anchors(key)]
        # A build whose shaping tables no PDF kept: borrow anchors, by glyph name, from another
        # build of the same family (ligature designs are stable across a family's versions).
        sources += [_family_anchors(norm_font_name(font_name.partition("#")[0]))]
        for gp in sources:
            if gp is None:
                continue
            marks, ligs, order, upem = gp
            if names is None or not (0 <= base_gid < len(names) and 0 <= mark_gid < len(names)):
                continue
            base_name, mark_name = names[base_gid], names[mark_gid]
            if gp is sources[0] and 0 <= base_gid < len(order):
                base_name, mark_name = order[base_gid], order[mark_gid]
            mk = marks.get(mark_name)
            comps = ligs.get(base_name)
            if mk and comps and len(comps) == len(letters):
                cls, mx = mk
                if all(cls in c for c in comps):
                    return [(i, (c[cls] - mx) / upem) for i, c in enumerate(comps)]
        font = self.hb_font(font_name)
        if font is None:
            return None
        upem = font.face.upem
        out = []
        for i in range(len(letters)):
            word = "".join(letters[: i + 1]) + mark_text + "".join(letters[i + 1:])
            found = None
            for pre, post in (("", ""), ("\u0640", ""), ("", "\u0640"), ("\u0640", "\u0640")):
                buf = hb.Buffer()
                buf.add_str(pre + word + post)
                buf.direction, buf.script, buf.language = "rtl", "Arab", "ar"
                hb.shape(font, buf, {})
                x = 0
                base_x = mark_x = None
                for info, pos in zip(buf.glyph_infos, buf.glyph_positions, strict=True):
                    if info.codepoint == base_gid and base_x is None:
                        base_x = x + pos.x_offset
                    elif info.codepoint == mark_gid and mark_x is None:
                        mark_x = x + pos.x_offset
                    x += pos.x_advance
                if base_x is not None and mark_x is not None:
                    found = (mark_x - base_x) / upem
                    break
            if found is None:
                return None  # the ligature does not form with a mark on this letter
            out.append((i, found))
        return out

    def coverage(self, font_name: str, text: str, gid: int) -> tuple[str, str]:
        """Shape `text` (alone or joined on either side) and return the characters glyph `gid`
        covers: ("yes", text), ("no", "") if it is never drawn, ("unknown", "") if the font
        cannot shape `text` (a letter missing from its cmap)."""
        font = self.hb_font(font_name)
        if font is None or not text:
            return "unknown", ""
        shaped_any = False
        # Contexts a glyph may need: alone, joined on either side, or after a letter that does
        # not join forward (some builds draw ه after ذ as an isolated form distinct from ه alone).
        contexts = (("", ""), ("\u0640", ""), ("", "\u0640"), ("\u0640", "\u0640"),
                    ("\u0627", ""), ("\u0627", "\u0640"), ("\u062f", ""), ("\u062f", "\u0640"))
        for pre, post in contexts:
            variant = pre + text + post
            buf = hb.Buffer()
            buf.add_str(variant)
            buf.direction, buf.script, buf.language = "rtl", "Arab", "ar"
            hb.shape(font, buf, {})
            infos = buf.glyph_infos
            if any(i.codepoint == 0 for i in infos):
                continue
            shaped_any = True
            # Only a glyph that starts inside `text` speaks for it. The context letter (د in
            # "دَ") may be this very glyph, and HarfBuzz merges a following mark into its
            # cluster: taking that hit made the font's own د "cover" a fatha.
            hit = next((i for i in infos if i.codepoint == gid
                        and len(pre) <= i.cluster < len(pre) + len(text)), None)
            if hit is None:
                continue
            starts = sorted({i.cluster for i in infos})
            nxt = next((c for c in starts if c > hit.cluster), len(variant))
            lo, hi = max(hit.cluster, len(pre)), min(nxt, len(pre) + len(text))
            covered = variant[lo:hi].replace("\u0640", "") if lo < hi else ""
            if covered:
                return "yes", covered
        return ("no", "") if shaped_any else ("unknown", "")

    def _with_full_cmap(self, key: str, buf: bytes) -> bytes:
        maps = self._gsub_maps(key)
        return complete_cmap_bytes(buf, maps[0] if maps else {})

    def _gsub_maps(self, key: str):
        """Reverse GSUB: substituted glyph -> source glyph(s); plus name -> codepoint."""
        if key in self._gsub:
            return self._gsub[key]
        result = None
        buf = self._buffer(key)
        if buf:
            entry = self._match(key)[0]
            if entry is not None:  # Word 2019 subsets have no GSUB; the bank copy does
                buf = _bank().path(entry).read_bytes()
            try:
                tt = TTFont(io.BytesIO(buf), lazy=True)
                single: dict[str, str] = {}
                liga: dict[str, list[str]] = {}
                if "GSUB" in tt:
                    for lookup in tt["GSUB"].table.LookupList.Lookup:
                        for st in lookup.SubTable:
                            if lookup.LookupType == 7:
                                st = st.ExtSubTable
                            kind = getattr(st, "LookupType", lookup.LookupType)
                            if kind == 1:
                                for src, dst in st.mapping.items():
                                    single.setdefault(dst, src)
                            elif kind == 4:
                                for first, ligs in st.ligatures.items():
                                    for lig in ligs:
                                        liga.setdefault(lig.LigGlyph, [first, *lig.Component])
                best = tt.getBestCmap() or {}
                cmap = {name: cp for cp, name in best.items()}
                if 0x0654 in best:  # one glyph for hamza above and the rare "high hamza" U+0674
                    cmap[best[0x0654]] = 0x0654
                result = (single, liga, cmap, tt.getGlyphOrder())
            except Exception:  # noqa: BLE001
                result = None
        self._gsub[key] = result
        return result

    def _made_of(self, key: str, gid: int) -> str | None:
        """The letters a glyph is substituted for, whatever its own name says."""
        maps = self._gsub_maps(key)
        if maps is None or not 0 <= gid < len(maps[3]):
            return None
        single, liga, _, order = maps
        parts = liga.get(order[gid]) or ([single[order[gid]]] if order[gid] in single else [])
        index = {n: i for i, n in enumerate(order)}
        texts = [self._gsub_text(key, index[p]) for p in parts]
        if not texts or None in texts:
            return None
        return unicodedata.normalize("NFKC", "".join(texts)).replace(" ", "")

    def _gsub_text(self, key: str, gid: int) -> str | None:
        maps = self._gsub_maps(key)
        if maps is None or not 0 <= gid < len(maps[3]):
            return None
        single, liga, cmap, order = maps
        glyph_name = order[gid]

        def walk(name: str, depth: int) -> str | None:
            if depth > 8:
                return None
            if name in cmap:
                return chr(cmap[name])
            decoded = _from_name(name)
            if decoded is not None:
                return decoded
            if name in liga:
                parts = [walk(c, depth + 1) for c in liga[name]]
                return None if any(p is None for p in parts) else "".join(parts)
            if name in single:
                return walk(single[name], depth + 1)
            return None

        return walk(glyph_name, 0)

    def resolve_space(self, font_name: str, gid: int, width: float) -> str:
        """Real text of a glyph whose ToUnicode says whitespace: ' ', '' (drop) or marks/letters."""
        info = self._glyph_info(self.key(font_name))
        if info is None or gid < 0 or gid >= len(info[0]):
            return SPACE
        name = info[0][gid]
        if name in SPACE_NAMES:
            return SPACE
        if drawn := self.drawn_text(font_name, gid):
            return drawn
        cp = info[1].get(gid)
        text = chr(cp) if cp is not None and cp >= 0x20 else _from_name(name)
        if text in _SIGNS:
            return text
        if text is None:
            # A ligature glyph Word mapped to a space (Traditional Arabic بآ): the font's GSUB
            # still says which letters it is made of.
            made_of = self.glyph_chars(font_name, gid)
            if made_of and any("\u0621" <= c <= "\u06ff" and c != "\u0640" and not _is_mark(c) for c in made_of):
                return made_of
            return DROP if width < 0.5 else SPACE
        text = unicodedata.normalize("NFKC", text).replace(" ", "")
        if not text or text == "\u0640" or text.isspace():  # tatweel: justification, not text
            return DROP if text != " " else SPACE
        return text


def complete_cmap(tt: TTFont, single: dict[str, str]) -> dict[int, str]:
    """cmap entries a subsetter dropped, rebuilt from the font itself:
      * glyph names that spell a base character (uni0644, afii57444);
      * presentation-form glyphs (uniFECB = initial ع): the glyph GSUB substitutes *from* is the
        nominal glyph of the base letter, whatever it is called (glyph00184); an isolated form
        with no source is itself the nominal glyph.
    Returns only the added entries."""
    from fontTools.agl import toUnicode

    best = tt.getBestCmap() or {}
    added: dict[int, str] = {}
    pres = [(cp, name) for cp, name in best.items() if 0xFB50 <= cp <= 0xFEFF]
    for name in tt.getGlyphOrder():
        text = toUnicode(name) if not name.startswith((".", "glyph")) else ""
        if len(text) != 1:
            continue
        cp = ord(text)
        if 0xFB50 <= cp <= 0xFEFF:
            pres.append((cp, name))
        elif cp not in best:
            added.setdefault(cp, name)
    for cp, name in pres:
        dec = unicodedata.decomposition(chr(cp)).split()
        if len(dec) != 2 or not dec[0].startswith("<"):
            continue
        base = int(dec[1], 16)
        if base in best or base in added:
            continue
        src = name
        for _ in range(4):  # follow single substitutions back to the nominal glyph
            if src not in single:
                break
            src = single[src]
        own = toUnicode(src) if not src.startswith((".", "glyph")) else ""
        if own and own != chr(base):
            continue  # the chain led to a glyph that is some other character
        if src != name or dec[0] == "<isolated>":
            added[base] = src
    return added


def complete_cmap_bytes(buf: bytes, single: dict[str, str]) -> bytes:
    from fontTools.ttLib.tables._c_m_a_p import cmap_format_12

    tt = TTFont(io.BytesIO(buf), lazy=True)
    if "cmap" not in tt:
        return buf
    added = complete_cmap(tt, single)
    if not added:
        return buf
    sub = cmap_format_12(12)
    sub.platformID, sub.platEncID, sub.language = 3, 10, 0
    sub.cmap = {**(tt.getBestCmap() or {}), **added}
    tt["cmap"].tables = [t for t in tt["cmap"].tables if not (t.platformID == 3 and t.platEncID == 10)]
    tt["cmap"].tables.append(sub)
    out = io.BytesIO()
    tt.save(out)
    return out.getvalue()


# Bank fonts are large (Payami ~11 MB): load each once per process and share across documents.
_BANK = None
_BANK_FONTS: dict[str, hb.Font] = {}
_BANK_MATCH: dict[str, object] = {}
_LEXICONS: dict[str, object] = {}
_DOTTED: dict[str, object] = {}


def _bank():
    global _BANK
    if _BANK is None:
        from ..config import settings
        from .fontbank import FontBank

        _BANK = FontBank(settings().fontbank_dir)
    return _BANK


_BANK_RENUMBERED: dict[tuple[str, str], tuple[object, dict[int, int]]] = {}
_ANCHORS: dict[str, object] = {}


def _bank_renumbered(buf: bytes, family: str) -> tuple[object, dict[int, int]]:
    key = (hashlib.md5(buf, usedforsecurity=False).hexdigest(), family)
    if key not in _BANK_RENUMBERED:
        try:
            _BANK_RENUMBERED[key] = _bank().match_renumbered(TTFont(io.BytesIO(buf), lazy=True), family)
        except Exception:  # an unreadable font stays as it is
            log.debug("renumbered match failed", exc_info=True)
            _BANK_RENUMBERED[key] = (None, {})
    return _BANK_RENUMBERED[key]


def _bank_match(buf: bytes) -> tuple[object, set[int]]:
    """(bank entry or None, glyph ids the bank cannot vouch for) for an embedded font."""
    digest = hashlib.md5(buf, usedforsecurity=False).hexdigest()
    if digest not in _BANK_MATCH:
        try:
            tt = TTFont(io.BytesIO(buf), lazy=True)
            entry = _bank().match(tt)
            untrusted: set[int] = set()
            if entry is None:
                entry, untrusted = _bank().match_outlines(tt)
            _BANK_MATCH[digest] = (entry, untrusted)
        except Exception:  # no bank copy: the subset is used as it is
            log.debug("bank match failed", exc_info=True)
            _BANK_MATCH[digest] = (None, set())
    return _BANK_MATCH[digest]


def _bank_entry(buf: bytes):
    return _bank_match(buf)[0]


def _bank_font_for(entry) -> hb.Font | None:
    if entry is None:
        return None
    if entry.file not in _BANK_FONTS:
        _BANK_FONTS[entry.file] = hb.Font(hb.Face(_bank().path(entry).read_bytes()))
    return _BANK_FONTS[entry.file]


class _Drawings:
    """What the outlines of one embedded font say its glyphs are (see FontRegistry.drawn_text)."""

    def __init__(self, buf: bytes):
        self._tt = TTFont(io.BytesIO(buf), lazy=True)
        self._order = self._tt.getGlyphOrder() if "glyf" in self._tt else []
        self._named = set((self._tt.getBestCmap() or {}).values()) if "cmap" in self._tt else set()
        self._text: dict[int, str | None] = {}

    def text(self, gid: int) -> str | None:
        if gid not in self._text:
            self._text[gid] = self._read(gid) if 0 <= gid < len(self._order) else None
        return self._text[gid]

    def _read(self, gid: int) -> str | None:
        from .fontbank import outline_hashes
        from .outlines import OUTLINES

        outline = outline_hashes(self._tt, [gid]).get(gid)
        if outline is None:
            return None
        if known := OUTLINES.get(outline[:12]):
            return known
        name = self._order[gid]
        glyph = self._tt["glyf"][name]
        if name in self._named or _from_name(name) is not None or not glyph.isComposite():
            return None
        parts = [_from_name(c.glyphName) for c in glyph.components]
        if None in parts:
            return None
        text = unicodedata.normalize("NFKC", "".join(parts))
        return text if text and all(_is_mark(c) for c in text) else None


_SIGNS = {"\ufdfa", "\ufdfb", "\ufdfd"}  # ﷺ ﷻ ﷽


def _starts_alike(letters: str, text: str) -> bool:
    """Whether both begin with the same letter: ToUnicode may keep only the first of a ligature."""
    a, b = _letters(letters)[:1], _letters(unicodedata.normalize("NFKC", text))[:1]
    return bool(a and b) and to_search(a) == to_search(b)


def _letters(text: str) -> str:
    return "".join(c for c in text if not _is_mark(c))


_HEH, _TEH_MARBUTA = frozenset("هہھۀۂ"), frozenset("ةۃ")
_WITH_HAMZA = frozenset("أإآؤئ")


def _as_drawn(letters: str, font_letters: str) -> str:
    """Letters that search folds together but that are never one glyph. The PDF's letter gives way
    to the font's where the page shows the difference:

      * the two dots of ة: medial heh (uniFEEC) mapped to ة gave جةم for جهم;
      * a hamza or madda the glyph itself draws: uni0625 mapped to ا gave الى for إلى. (Not the
        reverse: a hamza the font does not name may be drawn by a glyph of its own.)

    Any other spelling (ہ for ه, ی for ي) stays the author's."""
    if len(letters) != len(font_letters):
        return letters
    return "".join(
        f if (c in _HEH and f in _TEH_MARBUTA) or (c in _TEH_MARBUTA and f in _HEH) or f in _WITH_HAMZA
        else c
        for c, f in zip(letters, font_letters, strict=True))


def _is_punctuation(text: str) -> bool:
    # Not symbols: Quran fonts name a mark glyph after the dotted circle (U+25CC) it is shown on.
    return bool(text) and all(unicodedata.category(c)[0] == "P" for c in text)


def _is_arabic(text: str) -> bool:
    """Only Arabic letters and marks (and spaces between them)."""
    text = text.replace(" ", "")
    return bool(text) and all(
        "\u0600" <= c <= "\u06ff" and (unicodedata.category(c) == "Lo" or _is_mark(c)) for c in text)


def _own_marks(letters: str, named: str) -> str:
    """Put back the marks the font says this glyph draws itself (a ligature of letters and a
    mark, such as لیٰ or اً), after the letter they follow in the font's own decomposition.
    Only when the letters line up one to one; otherwise the letters stand alone."""
    if not any(_is_mark(c) for c in named):
        return letters
    font_letters = [c for c in named if not _is_mark(c)]
    if len(font_letters) != len(letters):
        return letters
    out, i = [], 0
    for c in named:
        if _is_mark(c):
            out.append(c)
        else:
            out.append(letters[i])
            i += 1
    return "".join(out)


_FAMILY_ANCHORS: dict[str, tuple | None] = {}


def _family_anchors(family: str):
    """Ligature anchors keyed by glyph *name*, merged from every bank font of a family."""
    family = family.removesuffix("bold").removesuffix("italic")
    if family in _FAMILY_ANCHORS:
        return _FAMILY_ANCHORS[family]
    marks: dict[str, tuple[int, int]] = {}
    ligs: dict[str, list[dict[int, int]]] = {}
    upem = None
    for e in _bank().entries:
        if not _slug_family(e.file).startswith(family):
            continue
        try:
            tt = TTFont(_bank().path(e), lazy=True)
        except Exception:  # an unreadable bank file contributes no anchors
            log.debug("cannot read bank font %s", e.file, exc_info=True)
            continue
        if "GPOS" not in tt or (upem and tt["head"].unitsPerEm != upem):
            continue
        upem = tt["head"].unitsPerEm
        for lookup in tt["GPOS"].table.LookupList.Lookup:
            for st in lookup.SubTable:
                kind = lookup.LookupType
                if kind == 9:
                    st, kind = st.ExtSubTable, st.ExtensionLookupType
                if kind != 5:
                    continue
                for g, rec in zip(st.MarkCoverage.glyphs, st.MarkArray.MarkRecord, strict=True):
                    marks.setdefault(g, (rec.Class, rec.MarkAnchor.XCoordinate))
                for g, attach in zip(st.LigatureCoverage.glyphs, st.LigatureArray.LigatureAttach, strict=True):
                    if g in ligs:
                        continue
                    comps = [{} for _ in attach.ComponentRecord]
                    for ci, comp in enumerate(attach.ComponentRecord):
                        for cls, anchor in enumerate(comp.LigatureAnchor):
                            if anchor is not None:
                                comps[ci].setdefault(cls, anchor.XCoordinate)
                    ligs[g] = comps
    _FAMILY_ANCHORS[family] = (marks, ligs, [], upem) if upem else None
    return _FAMILY_ANCHORS[family]


def _slug_family(file: str) -> str:
    return re.sub(r"[^a-z]", "", file.rsplit("-", 2)[0].lower())


def _interleave(letters: str, tounicode: str) -> str:
    """Put ToUnicode's marks back after the letter they followed (لِ + لح -> لِح)."""
    have = [c for c in tounicode if not _is_mark(c)]
    if have != list(letters[: len(have)]):
        return letters
    out, li = [], 0
    for c in tounicode:
        if _is_mark(c):
            out.append(c)
        else:
            out.append(letters[li])
            li += 1
    out.append(letters[li:])
    return "".join(out)


def _renamed_by_subsetter(tt: TTFont) -> bool:
    """Whether the font's only character map is the producer's own codes (U+F001, U+F002 ... in
    order of use, as Ghostscript writes): they say nothing about what a glyph is."""
    tables = tt["cmap"].tables if "cmap" in tt else []
    return bool(tables) and not tt.getBestCmap() and all(t.platformID == 1 or t.platEncID == 0 for t in tables)


def _is_mark(ch: str) -> bool:
    return unicodedata.category(ch) in ("Mn", "Me")


def _from_name(name: str) -> str | None:
    text = None
    m = _UNI.match(name)
    if m:
        hexes = m.group(1)
        text = "".join(chr(int(hexes[i:i + 4], 16)) for i in range(0, len(hexes), 4))
    else:
        m = _U.match(name)
        if m:
            text = chr(int(m.group(1), 16))
    if text is None:
        return None
    # Private-use names (uniF003) are codes of the font or its subsetter, not characters.
    text = "".join(c for c in text if unicodedata.category(c) not in ("Cc", "Cs", "Co"))
    return text or None
