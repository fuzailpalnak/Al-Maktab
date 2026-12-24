"""Books of data/shamela-digital-library/new_docs_2: titles drawn as pictures, every hadith line tagged
as a heading, glyphs whose names lie. The facts were read off the printed pages."""

from functools import cache
from pathlib import Path

import pymupdf
import pytest

from almaktab.extract.layout import Line, _invisible_space, visual_units
from almaktab.extract.model import Annotation, Glyph
from almaktab.extract.pictures import as_glyphs, picture_words
from almaktab.extract.pipeline import _same_digits, _split_label, extract_pdf

DATA = Path(__file__).resolve().parents[3] / "data"
NEW = DATA / "shamela-digital-library" / "new_docs_2"


class FakeTree:
    """Structure elements as nested lists: an element is (role, ActualText, kids)."""

    def __init__(self, *top):
        self.all = [("Root", "", list(top))]
        self.root = 0

    def kids(self, x):
        return self.all[x][2] if 0 <= x < len(self.all) else []

    def child(self, x, index, role=None):
        kid = self.kids(x)[index]
        self.all.append(kid)
        return len(self.all) - 1

    def text(self, x):
        return self.all[x][1]


def picture(index, x0, x1):
    return {"type": 2, "raw": "Span", "index": index, "blocks": [{"type": 1, "bbox": (x0, 0, x1, 20)}]}


def test_words_of_pictures_keep_their_spaces_and_do_not_overlap():
    span = lambda text: ("Span", text, [])
    tree = FakeTree(("P", "", [span("wa"), span(" "), span("Itteba"), span("-"), span("")]))
    page = [{"type": 2, "raw": "P", "index": 0, "blocks": [
        picture(0, 10, 40), picture(2, 36, 80), picture(3, 74, 84), picture(4, 90, 99)]}]
    found = picture_words(page, tree)
    assert [t for _, t, _ in found] == ["wa ", "Itteba", "-"]  # a picture without a text stays unread
    assert [box[2] for _, _, box in found] == [36, 74, 84]


def test_letters_of_a_picture_stand_in_reading_order():
    letters = as_glyphs("lena", (100, 0, 140, 20), 3, 7)
    assert [(g.text, g.x0, g.seq) for g in letters] == [("l", 100, 7), ("e", 110, 8), ("n", 120, 9), ("a", 130, 10)]


@pytest.mark.parametrize(("typed", "read"), [
    ("۱0. مفاد", "۱۰. مفاد"), ("1٠. حدیث", "10. حدیث"), ("[البقرہ: 2۵۶]", "[البقرہ: 256]"),
    ("1لله کے رسول", "الله کے رسول"), ("صفحہ 1 لله", "صفحہ 1 لله")])
def test_one_script_of_digits_in_a_number(typed, read):
    assert _same_digits(typed) == read


def test_a_latin_note_whose_number_is_drawn_first_has_a_label():
    assert _split_label("Emerald 1", [], number_first=True)[:2] == ("1", "Emerald")
    assert _split_label("Surah 1", [])[0] is None
    assert _split_label("1 Emerald", [Annotation("footnote_ref", 0, 1, {"label": "1"})])[:2] == ("1", "Emerald")


def test_a_thin_space_under_a_letter_is_not_one():
    def g(text, x0, x1, seq):
        return Glyph(text=text, gid=1, font="F", size=15.0, x0=x0, x1=x1, y0=0, y1=0, baseline=0, seq=seq)
    # تُصِيبَهُمْ and then a real space, as set in AlQalam Quran Majeed
    row = [g("بهم", 259.1, 278.1, 1), g(" ", 278.1, 279.6, 2), g("ي", 278.1, 283.2, 3), g("ا", 291.1, 296.0, 4),
           g(" ", 296.0, 297.5, 5), g("ن", 297.5, 306.0, 6)]
    assert [_invisible_space(row, i) for i in (1, 4)] == [True, False]
    assert "".join(u.text for u in visual_units(Line(0, 15.0, row), {})) == "بهمياْ ن".replace("ْ", "")


@cache
def pages(folder: Path, name: str, *numbers: int):
    path = next(folder.glob(name), None)
    if path is None:
        pytest.skip(f"{name} not available")
    if not numbers:
        return extract_pdf(path)
    doc = pymupdf.open(path)
    doc.select([n - 1 for n in numbers])
    return extract_pdf(doc.tobytes())


def text(*args) -> str:
    return "\n".join(b.text for b in pages(*args).blocks)


def test_sahaba_titles_are_read_from_their_pictures():
    doc = pages(NEW, "Sahaba*.pdf")
    lines = [b.text for b in doc.blocks]
    assert "❄ Rasool ﷺ ne jo diya woh sab lena." in lines
    assert "❄ Taa’at-e-Rasool wa Itteba-e-Rasool" in lines
    assert "5. Jam’-e-Hadees mein mujaahada" in lines
    assert doc.stats["pages_with_pictures"] == []
    titles = [b.text for b in doc.blocks if b.kind == "heading"]
    assert len(titles) == 31 and "6. حدیث کے لیے پر مشقت سفر کرنا" in titles
    assert not any(b.kind == "heading" and b.lang == "ar" for b in doc.blocks)
    body = "\n".join(lines)
    for word in ("آخرت", "خریدا", "سُنتا ہوں", "بُشیر عدوی", "کے کاتب", "کو منبر", "رحمها الله"):
        assert word in body
    for misread in ("آحزت", "حزیدا", "ستنا", "سنیے پر", "کابت", "مبنر"):
        assert misread not in body


def test_hayaat_has_its_roman_titles():
    lines = [b.text for b in pages(DATA, "Hayaat e taiyyaba.pdf").blocks]
    assert "2. Bid'at se Ijtenaab" in lines and "41. Khaatime ki Fikr" in lines


def test_a_quran_font_that_reuses_the_codes_of_other_ligatures():
    found = text(NEW, "Janna*.pdf")
    for word in ("كَأْسٍ كَانَ", "ذُرِّيَّتَهُمْ", "الْكَوْثَرَ", "شَانِئَكَ", "الْاَبْرَارَ يَشْرَبُوْنَ"):
        assert word in found
    assert "كَبح" not in found
    assert "Abu Bakr رضي الله عنه ne arz" in found


def test_a_redrawn_ligature_keeps_its_second_letter():
    assert "لَا تُجَالِسُوا أَهْلَ" in text(NEW, "Ilhaad*.pdf")


def test_a_paragraph_that_begins_with_a_digit_is_no_second_note():
    notes = [b for b in pages(NEW, "Emailing*.pdf").blocks if b.kind == "footnote" and b.page_start == 10]
    assert [b.label for b in notes] == ["1"]
