"""Golden checks on real PDFs from data/ (skipped when the files are not present)."""

import re
import unicodedata
from pathlib import Path

import pytest

from almaktab.extract.pipeline import extract_pdf

DATA = Path(__file__).resolve().parent.parent / "data"


def _doc(name: str):
    path = DATA / name
    if not path.exists():
        pytest.skip(f"{name} not available")
    return extract_pdf(path, title=path.stem)


@pytest.fixture(scope="module")
def hayaat():
    return _doc("Hayaat e taiyyaba.pdf")


def texts(doc) -> str:
    return "\n".join(b.text for b in doc.blocks)


def test_urdu_nastaleeq_ligatures_in_logical_order(hayaat):
    t = texts(hayaat)
    assert "اللہ تعالی نے فرمایا" in t
    assert "جو شخص بھی نیک عمل کرے" in t
    assert "پاکیزہ زندگی کے ۴۰ نبوی اُصول" in t


def test_vocalised_quran_is_exact(hayaat):
    t = texts(hayaat)
    assert "﴿مَنْ عَمِلَ صَالِحًا مِنْ ذَكَرٍ أَوْ أُنْثَى وَهُوَ مُؤْمِنٌ" in t
    assert "أَجْرَهُمْ بِأَحْسَنِ" in t


def test_arabic_ligatures_repaired(hayaat):
    t = texts(hayaat)
    assert "وإنما خص أحسن أعمالهم" in t  # was إمنا / أعماهلم in naive extraction


def test_footnotes_split_labelled_and_linked(hayaat):
    notes = [b for b in hayaat.blocks if b.kind == "footnote"]
    assert notes and all(b.label for b in notes[:5])
    refs = [a for b in hayaat.blocks for a in b.annotations if a.kind == "footnote_ref" and "block" in a.data]
    assert refs, "in-text markers should point at their footnote blocks"
    target = hayaat.blocks[refs[0].data["block"]]
    assert target.kind == "footnote" and target.label == refs[0].data["label"]


def test_running_heads_and_page_numbers_dropped(hayaat):
    assert not any(b.text.strip().isdigit() for b in hayaat.blocks)


def test_untagged_fallback_on_quartz_pdf():
    doc = _doc("Khawaarij Ke Ausaaf.pdf")
    assert doc.stats.get("structure_unusable") == 1
    t = texts(doc)
    assert "قُلْ هَلْ نُنَبِّئُكُمْ بِالْأَخْسَرِينَ أَعْمَالًا" in t
    assert "\x00" not in t


# --- vocalised Arabic: font-proven glyph identity and mark placement ------------------------

BANK = Path(__file__).resolve().parent.parent / "var" / "fontbank" / "index.json"
_DOUBLE_VOWEL = re.compile(r"[\u064B-\u0650\u0652]\u0651?[\u064B-\u0650\u0652]")


def _doc_glob(pattern: str):
    if not BANK.exists():
        pytest.skip("font bank not built (almaktab fontbank ...)")
    hits = sorted(DATA.glob(pattern))
    if not hits:
        pytest.skip(f"{pattern} not available")
    return extract_pdf(hits[0], title=hits[0].stem)


def _norm(t: str) -> str:
    return unicodedata.normalize("NFC", t)


@pytest.fixture(scope="module")
def khawaarij():
    return _doc_glob("Khawaarij*.pdf")


def test_marks_land_on_their_own_letter(khawaarij):
    t = _norm(texts(khawaarij))
    # stream order + the font's ligature anchors put each mark on the right letter
    for phrase in ("يُحْسِنُونَ صُنْعًا", "لَهُمْ", "بِإِحْسَانٍ", "الْخَوَارِجُ"):
        assert _norm(phrase) in t, phrase


def test_no_letter_carries_two_vowels(khawaarij):
    # never valid Arabic: was 192 before mark placement used stream order and GPOS anchors
    assert len(_DOUBLE_VOWEL.findall(_norm(texts(khawaarij)))) <= 2


def test_letters_mapped_as_marks_are_not_lost():
    doc = _doc_glob("00 This*.pdf")
    t = _norm(texts(doc))
    assert _norm("وَالتَّسَاهُلُ") in t  # ل mapped as a fatha by ToUnicode, once dropped
    assert "االله" not in t  # ﷲ after a separately drawn alef draws لله


def test_build_variant_font_identified_by_outlines():
    doc = _doc_glob("Usool*.pdf")
    t = _norm(texts(doc))
    # Traditional Arabic 1167 (no shaping tables anywhere) matched to the 1094 build
    assert _norm("لَا تَهْدِي") in t and _norm("إِنَّا") in t


def test_swapped_space_and_fatha_mapping():
    doc = _doc_glob("Qawaaid-e-Asma*.pdf")
    t = _norm(texts(doc))
    assert "ہےَ" not in t and "کہَ" not in t


# --- letters whose ToUnicode says "mark" ---------------------------------------------------------

_MARKS = re.compile(r"[\u064B-\u065F\u0670]")
QUDSI = "احادیثِ قدسیہ مورواڑی عربی.pdf"


@pytest.fixture(scope="module")
def qudsi():
    return _doc(QUDSI)


def test_letter_glyph_mapped_as_fatha_keeps_its_letter(qudsi):
    # Traditional Arabic gid 174 is uni062F (د); Word's ToUnicode maps it to a fatha. A shaping
    # context that itself began with د once made the font "agree" with the fatha, and the empty
    # result was silently filed as justification (p. 40: قَتَاة, لأبي او).
    t = _MARKS.sub("", texts(qudsi))
    assert "عن أبي قتادة" in t
    assert "لأبي داود" in t
    assert "عن أبي قتاة" not in t and "لأبي او " not in t


def test_named_letters_are_never_filed_as_justification(qudsi):
    # Justification is tatweel only; a glyph the font names as a letter is text or a stated loss.
    import pymupdf

    from almaktab.extract.fonts import FontRegistry

    doc = pymupdf.open(DATA / QUDSI)
    fonts = FontRegistry(doc)
    fonts.register_page(39)
    span = next(s for s in doc[39].get_texttrace() if any(c[1] == 174 for c in s["chars"]))
    font = fonts.font_for(39, span["font"], [c[1] for c in span["chars"][:8]])
    assert fonts.repair(font, 174, "\u064e", 5.0) == "د"
    assert fonts.coverage(font, "\u064e", 174)[0] != "yes"  # the context د is not this text


def test_bare_hamza_mapped_as_sukun_keeps_its_letter():
    # Traditional Arabic gid 160 is uni0621 (ء); ToUnicode says sukun. Search folding erases a
    # bare hamza, which once made "no letters" match it and dropped the glyph.
    import pymupdf

    from almaktab.extract.fonts import FontRegistry

    path = DATA / "Waqt-ki-Tanzeem.pdf"
    if not path.exists():
        pytest.skip("Waqt-ki-Tanzeem.pdf not available")
    doc = pymupdf.open(path)
    fonts = FontRegistry(doc)
    for page in doc:
        fonts.register_page(page.number)
        for span in page.get_texttrace():
            if any(c[1] == 160 and chr(c[0]) == "\u0652" for c in span["chars"]):
                font = fonts.font_for(page.number, span["font"], [c[1] for c in span["chars"][:8]])
                assert fonts.repair(font, 160, "\u0652", 4.0) == "ء"
                return
    pytest.fail("no hamza glyph mapped as sukun found")
