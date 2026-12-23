"""Unit tests for the deterministic core: inverse bidi, normalisation, citations, snippets."""

from almaktab.extract.citations import find_quran, surah_number
from almaktab.extract.layout import Unit, mirror_unmapped, to_logical
from almaktab.extract.model import Glyph
from almaktab.extract.text import detect_lang, text_class, to_display, to_search
from almaktab.storage.repository import snippet


def units(*texts: str) -> list[Unit]:
    """Visual left-to-right units, as a PDF draws them."""
    out = []
    for i, t in enumerate(texts):
        g = Glyph(t, i + 1, "F", 10, i * 10, i * 10 + 9, 0, 10, 10)
        out.append(Unit(g, t, text_class(t)))
    return out


def logical(*texts: str, rtl: bool = True) -> str:
    return "".join(u.text for u in to_logical(units(*texts), rtl))


def test_ligature_glyphs_are_reversed_as_units_not_characters():
    # فرمایا drawn left-to-right as the glyphs [یا][ما][فر]
    assert logical("یا", "ما", "فر") == "فرمایا"
    # اللہ drawn as [للہ][ا]
    assert logical("للہ", "ا") == "اللہ"


def test_numbers_inside_rtl_keep_their_order():
    # [النحل: 97] is drawn right-to-left; the leftmost glyph is the closing bracket, and Word's
    # ToUnicode already gives the logical character for each mirrored bracket glyph.
    assert logical("]", "9", "7", " ", ":", "ل", "ح", "ن", "ل", "ا", "[") == "[النحل: 97]"
    assert logical("7", "/", "3", "1", "1") == "7/311"


def test_latin_run_inside_rtl_is_restored():
    assert logical("I", "S", "I", "S", " ", "ہ", "ی") == "یہ ISIS"


def test_rtl_run_inside_ltr_paragraph():
    assert logical("S", "e", "e", " ", "ل", "ا", "ق", rtl=False) == "See قال"


def test_quran_brackets_open_and_close_the_verse_in_an_ltr_paragraph():
    # ﴿قل﴾ is drawn ﴾لق﴿ whichever way its paragraph runs
    assert logical("a", " ", "﴾", "ل", "ق", "﴿", " ", "b", rtl=False) == "a ﴿قل﴾ b"
    assert logical("﴾", "ل", "ق", "﴿", "﴾", "م", "ق", "﴿", rtl=False) == "﴿قم﴾﴿قل﴾"
    assert logical("﴾", "ل", "ق", rtl=False) == "قل﴾"  # the verse began on the line above
    assert logical("ل", "ق", "﴿", rtl=False) == "﴿قل"


def test_mirrored_brackets_stay_put_in_an_ltr_paragraph():
    assert logical("a", " ", "(", "ﷺ", ")", " ", "b", rtl=False) == "a (ﷺ) b"


def _mirrored(*texts: str, hint: str = " ") -> str:
    us = units(*texts)
    for u in us:
        u.glyph.hint = hint if u.text in "«»{}" else u.text
    mirror_unmapped(us)
    return "".join(u.text for u in us)


def test_bracket_without_a_mapping_is_mirrored_in_rtl_text():
    assert _mirrored("«", "م", "ع", "ن") == "»معن"
    assert _mirrored("ل", "ا", "ق", " ", "«", ".", "م") == "لاق ».م"


def test_bracket_with_a_mapping_or_in_latin_text_is_left_alone():
    assert _mirrored("«", "م", "ع", hint="«") == "«مع"
    assert _mirrored("«", "a", "b") == "«ab"
    assert _mirrored("م", "«", "a") == "م«a"


def test_search_folding_unifies_variants():
    assert to_search("اِنَّمَا الْأَعْمَالُ") == to_search("انما الاعمال")
    assert to_search("کی") == to_search("كي") == to_search("كى")
    assert to_search("الصلاة") == to_search("الصلاہ")
    assert to_search("aa'maal") == "aamaal"
    assert to_search("سورۃ ۹۷") == to_search("سورة 97")
    assert to_search("ﷺ") == to_search("صلى الله عليه وسلم")


def test_display_folds_presentation_forms_but_keeps_salawat():
    assert to_display("\uFEDF\uFEE0\uFEEA") == "لله"
    assert to_display("قال ﷺ") == "قال ﷺ"


def test_language_detection():
    assert detect_lang("اللہ تعالی نے فرمایا") == "ur"
    assert detect_lang("قال الله تعالى") == "ar"
    assert detect_lang("Allah Ta'ala ne farmaya") == "en"


def test_quran_citations():
    assert surah_number("النحل") == 16
    assert surah_number("سورۃ الفاتحہ") == 1
    anns = find_quran("﴿مَنْ عَمِلَ صَالِحًا﴾ [النحل: 97]")
    kinds = {a.kind for a in anns}
    assert kinds == {"quran", "quran_ref"}
    ref = next(a for a in anns if a.kind == "quran_ref")
    assert ref.data == {"surah": 16, "ayah_from": 97, "ayah_to": 97}
    ref = next(a for a in find_quran("[الكهف: 103، 104]") if a.kind == "quran_ref")
    assert (ref.data["ayah_from"], ref.data["ayah_to"]) == (103, 104)


def test_snippet_highlights_original_diacritised_word():
    text = "قَالَ رَسُولُ اللَّهِ: اِنَّمَا الاَعْمَالُ بِالنِّيَّاتِ"
    s = snippet(text, to_search("الاعمال").split())
    a, b = s["highlights"][0]
    assert s["snippet"][a:b] == "الاَعْمَالُ"
