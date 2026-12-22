"""Urdu Nastaleeq letters drawn as shape + dots, and honorific symbols, on the real PDFs."""

import re
from pathlib import Path

import pytest

from almaktab.extract.pipeline import extract_pdf
from almaktab.extract.symbols import decode_symbol, without_symbols
from almaktab.extract.text import detect_lang

ROOT = Path(__file__).resolve().parent.parent
BANK = ROOT / "var" / "fontbank"
_PUA = re.compile("[\ue000-\uf8ff]")


def _doc(pattern: str):
    if not (BANK / "index.json").exists():
        pytest.skip("font bank not built (almaktab fontbank ...)")
    hits = sorted((ROOT / "data").glob(pattern))
    if not hits:
        pytest.skip(f"{pattern} not available")
    return extract_pdf(hits[0], title=hits[0].stem)


def _text(doc) -> str:
    return "\n".join(b.text for b in doc.blocks)


@pytest.fixture(scope="module")
def waqt():
    return _doc("Waqt-ki-Tanzeem.pdf")


@pytest.fixture(scope="module")
def asma():
    return _doc("Qawaaid-e-Asma*.pdf")


def test_dots_decide_the_letter(waqt):
    t = _text(waqt)
    # Alvi Nastaleeq: ToUnicode gave each shape to the first letter met (قیامب, قزیب, کي طرخ)
    assert "قیامت اس وقت تک قائم نہیں ہوگی جب تک کہ وقت قریب قریب نہ ہو جائے" in t
    assert "کی طرح" in t
    for wrong in ("قیامب", "قزیب", "طرخ", "فزماتا"):
        assert wrong not in t, wrong


def test_alvi_can_be_verified(waqt):
    rtl = waqt.stats["words"]["rtl"]
    assert rtl["verified_ratio"] > 0.995  # was 0.517: the bank font had no letters in its cmap
    assert not waqt.stats["unbalanced_pages"]


def test_alef_madda_keeps_its_madda(asma):
    words = set(re.findall(r"\w+", _text(asma)))
    assert "آپ" in words and "آدمی" in words
    assert "اپ" not in words and "ادمی" not in words


def test_honorific_is_text_not_a_private_code(asma):
    t = _text(asma)
    assert "قَالَ الشَّيْخُ ابْنُ عُثَيْمِينَ رحمه الله:" in t
    assert not _PUA.search(t)


def test_arabic_typeface_keeps_arabic_letters(asma):
    assert "الشَّیْخُ" not in _text(asma)  # Farsi yeh: only for Nastaleeq fonts


def test_same_code_differs_by_font():
    assert decode_symbol("ABCDEE+AGA Arabesque#12", "\uf074") == "رضي الله عنه"
    assert decode_symbol("KFGQPCArabicSymbols01", "\uf074") == "رحمهما الله"
    assert decode_symbol("Traditional Arabic", "\uf074") is None


def test_honorific_does_not_set_the_language():
    assert detect_lang(without_symbols("Hazrat Umar رضي الله عنه ne kaha")) == "en"


def test_stacked_letters_stay_in_their_word():
    # م غ ي sit high above the baseline and were read as a line of their own
    t = _text(_doc("*مختصر تعارف*.pdf")).replace("ي", "ی")
    assert "ابی امیہ بن مغیرہ بھی موجود تھے" in t


# --- titles that Word tags inside a footnote or a list of another page ---------------------------


def test_title_is_not_part_of_the_previous_footnote(waqt):
    title = next(b for b in waqt.blocks if "قرب قیامت اور وقت کی بے برکتی" in b.text)
    assert (title.kind, title.level, title.page_start, title.page_end) == ("heading", 2, 6, 6)
    after = waqt.blocks[title.ordinal + 1]
    assert after.text.startswith("Qurb e qiyaamat aur waqt")  # its Roman Urdu twin
    note = next(b for b in waqt.blocks if b.kind == "footnote" and b.page_start == 5)
    assert note.page_end == 5 and note.text.endswith("(ص: 164)]")


def test_titles_of_several_pages_are_separate_blocks(waqt):
    titles = [b for b in waqt.blocks if b.kind == "heading"]
    assert len(titles) == 54
    assert all(b.page_start == b.page_end and b.text.count("•") <= 1 for b in titles)
    pages = [b.page_start for b in waqt.blocks if b.kind != "footnote"]
    assert pages == sorted(pages)
