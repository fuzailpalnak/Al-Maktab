"""Which line a glyph belongs to, and which way a line without letters reads. Every case is one that
a printed page of the library got wrong."""

from functools import cache
from pathlib import Path

import pymupdf
import pytest

from almaktab.extract.glyphs import _stacked_on
from almaktab.extract.layout import Unit, build_lines, has_direction, mirror_unmapped
from almaktab.extract.model import Glyph
from almaktab.extract.pipeline import extract_pdf
from almaktab.extract.text import NEUTRAL, NUM

DATA = Path(__file__).resolve().parents[3] / "data"


def glyph(text, x0, x1, baseline, seq, size=16.0):
    return Glyph(text=text, gid=1, font="F", size=size, x0=x0, x1=x1, y0=0, y1=0, baseline=baseline, seq=seq)


def test_letters_stacked_in_a_word_stand_on_the_one_before():
    # منہج as drawn in the Manhaj: its ن is nearer the line above than its own
    jeem, heh = glyph("ج", 275.4, 279.4, 126.6, 10), glyph("ه", 279.1, 283.1, 119.7, 11)
    noon = glyph("ن", 282.5, 282.5, 110.0, 12)
    assert _stacked_on(jeem, heh)
    heh.baseline = jeem.baseline
    assert _stacked_on(heh, noon)
    assert not _stacked_on(jeem, glyph("ه", 290.1, 294.1, 119.7, 11))  # another word
    assert not _stacked_on(jeem, glyph("1", 279.1, 283.1, 119.7, 11))  # a raised marker
    assert not _stacked_on(jeem, glyph("ه", 279.1, 283.1, 97.1, 11))  # the line above


def test_a_marker_whose_number_is_smaller_than_its_brackets_is_raised_whole():
    word = [glyph(c, 470 - 10 * i, 480 - 10 * i, 226.9, i, 24.0) for i, c in enumerate("الخوارج")]
    marker = [glyph("(", 401.6, 405.9, 218.5, 10, 15.6), glyph("1", 396.8, 401.5, 222.4, 11, 9.1),
              glyph(")", 392.9, 397.3, 218.5, 12, 15.6)]
    reference = [glyph(c, 370 - 8 * i, 378 - 8 * i, 226.9, 20 + i, 18.0) for i, c in enumerate("[حم22259](حسن)")]
    lines, _ = build_lines([*word, *marker, *reference])
    assert len(lines) == 1
    assert lines[0].sup == {id(g) for g in marker}


def test_digits_and_brackets_alone_have_no_direction():
    assert not has_direction([glyph(c, 0, 1, 0, 0) for c in "679)]"])
    assert has_direction([glyph("ط", 0, 1, 0, 0), glyph("1", 0, 1, 0, 1)])


@pytest.mark.parametrize(("rtl", "text"), [(True, ")٥("), (False, "(٥)")])
def test_brackets_mapped_to_their_shape_turn_with_their_paragraph(rtl, text):
    units = [Unit(glyph(c, i, i + 1, 0, i), c, cls) for i, (c, cls) in enumerate(zip("(٥)", (NEUTRAL, NUM, NEUTRAL), strict=True))]
    mirror_unmapped(units, lambda font, gid: None, rtl)
    assert "".join(u.text for u in units) == text


@cache
def pages(name: str, *numbers: int) -> str:
    path = DATA / name
    if not path.exists():
        pytest.skip(f"{name} not available")
    source, some = pymupdf.open(path), pymupdf.open()
    for n in numbers:
        some.insert_pdf(source, from_page=n - 1, to_page=n - 1)
    return "\n".join(b.text for b in extract_pdf(some.tobytes()).blocks)


def test_khawaarij_as_printed():
    text = pages("Khawaarij Ke Ausaaf.pdf", 68, 72, 220)
    assert "بدترین فرقہ" in text  # a title directly over its subtitle in the same font
    assert "(3/ 679)]" in text
    assert "هُمُ الْخَوَارِجُ.(1). [حم 22259]" in text


def test_a_hamza_drawn_at_the_origin_of_a_ligature_stays_on_it():
    assert "حصۂ اول" in pages("Azmat-e-Qur'aan CAMPUS PART 1 URDU.pdf", 1)


def test_manhaj_is_one_word():
    text = pages("00 This is not from the Manhaj of the Salaf 1-40.pdf", 3, 4, 5)
    assert text.count("منهج") == 7 and "مهج" not in text
    assert "منهجِ سلف: معنی اور اہمیت" in text.splitlines()
    assert "صحابہ اور وہ لوگ تھے" in text
