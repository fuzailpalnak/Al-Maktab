"""PDFs printed through PrimoPDF (Ghostscript): no tags, cut-off width tables, no names for Urdu
glyphs, marks drawn after their letters, brackets mapped to their shape. The facts below were read
off the printed pages."""

import io
import struct
from functools import cache
from pathlib import Path

import pytest
from fontTools.ttLib import TTFont

from almaktab.extract.anchors import Anchors
from almaktab.extract.fontbank import mend_widths
from almaktab.extract.layout import Unit, to_logical
from almaktab.extract.model import Block, PageBox
from almaktab.extract.pipeline import _drop_running_furniture, extract_pdf
from almaktab.extract.symbols import decode_vowel
from almaktab.extract.text import letter_forms, text_class

ROOT = Path(__file__).resolve().parents[3]
BOOKS = ROOT / "data" / "shamela-digital-library" / "new_docs"
BANK = ROOT / "var" / "fontbank"
needs_books = pytest.mark.skipif(not BOOKS.exists(), reason="the PDFs are not in the repository")


@cache
def book(name: str):
    return extract_pdf(BOOKS / name)


def page(name: str, number: int):
    return [b for b in book(name).blocks if b.page_start == number]


def test_a_cut_off_width_table_is_padded():
    path = BANK / "vijaya-422-d855ae.ttf"
    if not path.exists():
        pytest.skip("no font bank")
    whole = path.read_bytes()
    count = struct.unpack_from(">H", whole, 4)[0]
    record = next(12 + 16 * i for i in range(count) if whole[12 + 16 * i:16 + 16 * i] == b"hmtx")
    cut = bytearray(whole)
    struct.pack_into(">L", cut, record + 12, 40)
    with pytest.raises(Exception, match="hmtx"):
        _ = TTFont(io.BytesIO(bytes(cut)))["hmtx"].metrics
    mended = TTFont(io.BytesIO(mend_widths(bytes(cut))))
    names = mended.getGlyphOrder()
    assert len(mended["hmtx"].metrics) == len(names)
    assert mended["hmtx"][names[3]] == TTFont(path)["hmtx"][TTFont(path).getGlyphOrder()[3]]
    assert mend_widths(whole) == whole


def test_a_mark_belongs_where_the_font_attaches_it():
    points = Anchors(1000, {1: [{(1, 0): (500, 700)}], 2: [{(1, 0): (100, 700)}]}, {9: {(1, 0): (0, 700)}})
    assert points.distance(1, 9, 0.5, 0.0) == pytest.approx(0)
    assert points.distance(2, 9, 0.5, 0.0) == pytest.approx(0.4)
    assert points.distance(1, 8, 0.5, 0.0) is None


@pytest.mark.parametrize(("drawn", "letters"), [("ﲔ", "ين"), ("ﻨ", "ن"), ("ﷺ", "ﷺ"), ("ﷲ", "ﷲ"), ("نص", "نص")])
def test_presentation_forms_are_their_letters_but_signs_stay(drawn, letters):
    assert letter_forms(drawn) == letters


def test_private_vowel_codes_belong_to_traditional_arabic_only():
    assert decode_vowel("TraditionalArabic,Bold#7", "\ue82c") == "\u0651\u0650"
    assert decode_vowel("Wingdings#7", "\ue82c") == "\ue82c"


@pytest.mark.parametrize(("printed", "read"), [
    ("٣٢-٣١", "٣١-٣٢"), ("48-40", "40-48"),  # a range runs right to left
    ("٧/٣١١", "٧/٣١١"), ("2.5", "2.5"),
])
def test_ranges_and_numbers_in_arabic_text(printed, read):
    units = [Unit(None, c, text_class(c)) for c in printed + " ن"]
    assert "".join(u.text for u in to_logical(units, rtl=True)) == "ن " + read


def _block(text: str, number: int, y: float) -> Block:
    return Block(ordinal=0, kind="paragraph", text=text, lang="ar", direction="rtl",
                 boxes=[PageBox(number, 50, y, 300, y + 12)])


def test_a_line_repeated_under_titles_is_not_a_running_head():
    blocks = []
    for n in range(1, 6):
        blocks += [_block(f"title {'abcde'[n - 1]}", n, 20), _block("قال ﷺ", n, 40),
                   _block("text", n, 300), _block("Book / site", n, 780), _block(str(n), n, 780)]
    kept, removed = _drop_running_furniture(blocks, dict.fromkeys(range(1, 6), 842.0))
    assert removed == 10
    assert sum(b.text == "قال ﷺ" for b in kept) == 5


def test_an_introduction_is_never_a_running_head():
    blocks = [_block("قال تعالى:", n, 20) for n in range(1, 6)]
    assert _drop_running_furniture(blocks, dict.fromkeys(range(1, 6), 842.0))[1] == 0


@needs_books
def test_urdu_and_vocalised_arabic_read_as_printed():
    text = "\n".join(b.text for b in page("40 Hadeeth Regarding Women URDU FINAL.pdf", 6))
    assert "ماں بہترین سلوک کی حقدار ہے" in text
    assert "عَنْ أَبِي هُرَيْرَةَ رضي الله عنه قَالَ: جَاءَ رَجُلٌ إِلَى رَسُولِ اللهِ ﷺ، فَقَالَ: يَا رَسُولَ اللهِ" in text
    assert "«ثُمَّ أَبُوكَ» [خ: الأدب ٥٩٧١" in text
    assert "ایک شخص رسول اللہ ﷺ کے پاس آیا اور کہا: اے اللہ کے رسول، میرے اچھے سلوک کا سب سے زیادہ" in text


@needs_books
def test_a_wrapped_translation_is_one_paragraph_and_clauses_are_not():
    blocks = page("URDU.pdf", 5)
    assert any(b.text.startswith("منافقین {اپنے گمان میں}") and b.text.endswith("[سورۃ النساء ١٤٢]") for b in blocks)
    assert "إِنَّ الْمُنَافِقِينَ يُخَادِعُونَ اللَّهَ وَهُوَ خَادِعُهُمْ" in [b.text for b in blocks]
    assert blocks[0].kind == "heading"
    assert blocks[0].text == "٢.دکھاوے کے لیے نماز پڑھنا"


@needs_books
def test_letters_and_dots_from_two_copies_of_a_font_meet():
    texts = [b.text for b in page("URDU.pdf", 8)]
    assert "وضو کی پابندی مومن ہی کرتاہے۔" in texts
    assert texts.count("قال ﷺ:") == 2


@needs_books
def test_another_build_of_a_font_is_read_through_the_bank():
    texts = [b.text for b in page("Meelad un nabiy Final By Shaikh (Urdu).pdf", 4)]
    assert "قُلْ إِنْ كُنْتُمْ تُحِبُّونَ اللَّهَ" in texts
    assert "[آل عمران ٣١-٣٢]" in texts


@needs_books
def test_titles_of_body_size_and_notes_with_other_digits():
    blocks = page("Auliya of Allah.pdf", 4)
    assert [b.text for b in blocks if b.kind == "heading"] == ["٢.قرآن وسنت والے ہوتے ہیں", "٣.اہل الحدیث ہی ابدال ہیں"]
    assert [b.label for b in blocks if b.kind == "footnote"] == ["3", "4"]


@needs_books
@pytest.mark.parametrize("name", ["Tawakkul.pdf", "Hijab in Islam.pdf", "Auliya of Allah.pdf"])
def test_every_glyph_is_accounted_for_and_verified(name):
    stats = book(name).stats
    assert stats["coverage"] == 1.0
    assert stats["words"]["rtl"]["verified_ratio"] > 0.99
