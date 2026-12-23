"""Glyphs whose ToUnicode names another character than the font draws.

ة/ه and إ/ا are one letter to search, but different letters on the page: the search folding made
the font "agree" with a wrong mapping, and جَهْمٍ was stored as جَةْمٍ. Punctuation mapped to a letter
or a mark was never questioned at all: سُنَّةٌ! was stored as سُنَّةٌل."""

import pytest

from almaktab.extract.fonts import FontRegistry


@pytest.fixture
def repair(monkeypatch):
    """FontRegistry.repair for a single glyph with the given name."""

    def run(glyph_name: str, tounicode: str) -> str:
        fonts = FontRegistry(None)
        monkeypatch.setattr(fonts, "untrusted", lambda *_: False)
        monkeypatch.setattr(fonts, "_glyph_info", lambda _key: ([glyph_name], {}))
        return fonts.repair("F", 0, tounicode, 5.0)

    return run


@pytest.mark.parametrize("name", ["uniFEE9", "uniFEEA", "uniFEEB", "uniFEEC"])  # every joining form
def test_a_heh_mapped_as_teh_marbuta_is_a_heh(repair, name):
    assert repair(name, "ة") == "ه"


@pytest.mark.parametrize("name", ["uniFE93", "uniFE94"])
def test_a_teh_marbuta_mapped_as_heh_is_a_teh_marbuta(repair, name):
    assert repair(name, "ه") == "ة"


def test_heh_inside_a_ligature(repair):
    assert repair("uni06440647", "لة") == "له"


@pytest.mark.parametrize(("name", "letter"), [
    ("uniFEEC", "ه"), ("uniFE94", "ة"),
    ("uniFEEC", "ہ"), ("uni06C3", "ة"),  # the author's own heh or teh marbuta
    ("uniFEF2", "ی"), ("uniFEF2", "ى"),  # shared yeh shapes
])
def test_the_authors_own_letters_are_kept(repair, name, letter):
    assert repair(name, letter) == letter


@pytest.mark.parametrize(("name", "letter"), [("uni0625", "إ"), ("uni0623", "أ"), ("uni0622", "آ")])
def test_a_hamza_the_glyph_draws_is_kept(repair, name, letter):
    assert repair(name, "ا") == letter


def test_a_hamza_only_the_pdf_knows_is_kept(repair):
    assert repair("uni0627", "أ") == "أ"  # the hamza may be a glyph of its own


@pytest.mark.parametrize(("name", "tounicode", "char"), [
    ("uni0021", "ل", "!"), ("uni0022", "في", '"'), ("uni002C", "د", ","),
    ("uni007B", "ي", "}"), ("uni007D", "و", "{"),  # the shape { closes right-to-left text
    ("uni00AB", "م", "»"), ("uni00BB", "\u064e", "«"),  # mapped to a mark
    ("uniFD3E", "ل", "﴾"), ("uniFD3F", "\u064e", "﴿"),  # Quran brackets are not mirrored characters
])
def test_punctuation_mapped_to_arabic_is_punctuation(repair, name, tounicode, char):
    assert repair(name, tounicode) == char


@pytest.mark.parametrize(("name", "tounicode"), [("uni007B", "}"), ("uni0028", ")"), ("uni0031", "١")])
def test_punctuation_and_digits_mapped_as_such_are_left_alone(repair, name, tounicode):
    assert repair(name, tounicode) == tounicode


def test_a_mark_named_after_the_dotted_circle_stays_a_mark(repair):
    assert repair("uni25CC", "\u0650") == "\u0650"
