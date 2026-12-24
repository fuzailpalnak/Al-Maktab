"""A font without shaping tables, embedded or in the bank (KFGQPC Uthman Taha Naskh in a Word 2019
PDF): what its glyphs are comes from their drawings, and which letter a mark is on from the order
in which marks are drawn."""

import re
from pathlib import Path

import pytest
from test_headings import PROSE, make

from almaktab.extract.headings import mark_headings, on_band
from almaktab.extract.layout import _share_out, build_lines
from almaktab.extract.model import Glyph, PageBox
from almaktab.extract.pipeline import extract_pdf

DATA = Path(__file__).resolve().parents[3] / "data"
FATHA, KASRA, SUKUN, SHADDA_FATHA = "\u064e", "\u0650", "\u0652", "\u0651\u064e"


def glyph(text, x0, x1, seq, baseline=100.0):
    return Glyph(text=text, gid=seq, font="F", size=20, x0=x0, x1=x1, y0=0, y1=0, baseline=baseline, seq=seq)


def letters(base: str, *marks: tuple[str, float]) -> dict[int, str]:
    """marks in drawing order, as (text, x)"""
    drawn = [(0, glyph(m, x, x, i)) for i, (m, x) in enumerate(marks)]
    out: dict[int, str] = {}
    for i, m in _share_out(glyph(base, 0, 20, 99), drawn):
        out[i] = out.get(i, "") + m.text
    return out


def test_as_many_marks_as_letters_are_one_each_last_letter_first():
    assert letters("لي", (SUKUN, 9), (FATHA, 8)) == {0: FATHA, 1: SUKUN}  # إِلَيْكُمْ, both near the ل


@pytest.mark.parametrize(("base", "mark", "at", "letter"), [
    ("تى", FATHA, 2, 0),         # الْمَوْتَى: ى never has a vowel
    ("لي", KASRA, 4, 0),         # أَلِيمٌ: the ي lengthens the kasra
    ("لذ", SHADDA_FATHA, 12, 1),  # الَّذِي: the ل before a doubled letter is bare
])
def test_the_letter_left_bare_is_one_that_arabic_leaves_bare(base, mark, at, letter):
    assert letters(base, (mark, at)) == {letter: mark}


def test_a_high_mark_stays_on_the_line_of_the_letter_drawn_next():
    above = [glyph("ق", 0, 10, 1, baseline=70.0), glyph("و", 10, 20, 2, baseline=70.0), glyph("ل", 20, 30, 3, 70.0)]
    mark = glyph(FATHA, 5, 5, 4, baseline=82.0)  # nearer to the line above
    below = [glyph("أ", 0, 10, 5), glyph("ق", 10, 20, 6), glyph("ا", 20, 30, 7)]
    _, attached = build_lines([*above, mark, *below])
    assert list(attached) == [id(below[0])]


def test_a_title_on_a_band_ranks_above_one_of_nearly_its_size():
    blocks, styles = make(
        (PROSE, "paragraph", 2, "urdu", 18, 0, 3),
        ("1. پہلا باب", "heading", 3, "urdu", 28, 0, 1), ("1. پہلی فصل", "heading", 3, "urdu", 26, 0, 1),
        ("2. دوسرا باب", "heading", 4, "urdu", 32, 0, 1), ("1. دوسری فصل", "heading", 4, "urdu", 26, 0, 1))
    for i in (1, 3):
        styles[id(blocks[i])].band = True
    mark_headings(blocks, styles)
    assert [b.level for b in blocks] == [None, 1, 2, 1, 2]


def test_a_page_background_or_a_highlighted_word_is_not_a_band():
    title = PageBox(1, 200, 30, 400, 70)
    assert on_band(title, [(55, 28, 540, 76)], 595)
    assert not on_band(title, [(0, 0, 595, 842)], 595)
    assert not on_band(title, [(250, 28, 300, 76)], 595)


@pytest.fixture(scope="module")
def azmat():
    hits = sorted(DATA.glob("Azmat-e-Qur'aan*PART 1*.pdf"))
    if not hits or not (DATA.parent / "var/fontbank/index.json").exists():
        pytest.skip("Azmat-e-Qur'aan or the font bank not available")
    return extract_pdf(hits[0], title=hits[0].stem)


def test_verses_read_as_printed(azmat):
    text = "\n".join(b.text for b in azmat.blocks)
    for verse in ("اقْرَأْ بِاسْمِ رَبِّكَ الَّذِي خَلَقَ. خَلَقَ الْإِنْسَانَ مِنْ عَلَقٍ. اقْرَأْ وَرَبُّكَ الْأَكْرَمُ.",
                  "وَلَوْ تَقَوَّلَ عَلَيْنَا بَعْضَ الْأَقَاوِيلِ لَأَخَذْنَا مِنْهُ بِالْيَمِينِ",
                  "أَمْ يَقُولُونَ افْتَرَاهُ، بَلْ هُوَ الْحَقُّ مِنْ رَبِّكَ",
                  "الْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِينَ الرَّحْمَنِ الرَّحِيمِ"):
        assert verse in text
    assert not re.search("[\u064b-\u0650\u0652]\u0651?[\u064b-\u0650\u0652]", text)  # two vowels on a letter
    assert "اور آپ پر اللہ کا بڑا فضل" in text  # was آ پپر
    assert azmat.stats["words"]["rtl"]["failed"] == 0 and not azmat.stats["needs_review"]


def test_urdu_without_urdu_letters_is_told_by_its_typeface(azmat):
    lang = {b.text: b.lang for b in azmat.blocks}
    assert lang["عظمتِ قرآن"] == lang["• عقائد"] == lang["15. قصص وعبرت"] == "ur"
    assert lang["قال تعالى:"] == "ar"


def test_chapters_hold_their_subsections(azmat):
    assert sum(s.level == 1 for s in azmat.sections) == 22
    assert next(s.title for s in azmat.sections if s.parent == 1) == "1. یہ نبی ﷺ کا کلام نہیں"
