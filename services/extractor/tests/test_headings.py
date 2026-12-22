"""Section titles recognised by how they are printed (extract/headings.py)."""

from pathlib import Path

import pytest

from almaktab.extract.headings import Style, mark_headings, section_title
from almaktab.extract.model import Annotation, Block, PageBox
from almaktab.extract.pipeline import extract_pdf

ROOT = Path(__file__).resolve().parent.parent
PROSE = "یہ اردو کی ایک لمبی عبارت ہے جو کئی سطروں پر پھیلی ہوئی ہے اور کتاب کا عام متن ہے " * 3


def make(*rows):
    """rows of (text, kind, page, script, size, colour, lines)"""
    blocks, styles = [], {}
    for i, (text, kind, page, script, size, color, lines) in enumerate(rows):
        b = Block(ordinal=i, kind=kind, text=text, lang="ur", direction="rtl",
                  boxes=[PageBox(page, 0, 0, 1, 1)], level=1 if kind == "heading" else None)
        blocks.append(b)
        styles[id(b)] = Style(script, script, size, color, lines)
    return blocks, styles


def test_large_titles_are_headings_and_body_size_tags_are_not():
    blocks, styles = make(
        (PROSE, "paragraph", 2, "urdu", 18, 0, 3),
        ("۱. پہلا باب", "list_item", 3, "urdu", 36, 0xDE0000, 1),
        ("• پہلی فصل", "list_item", 3, "urdu", 22, 0x660066, 1),
        ("قَالَ رَسُولُ اللهِ", "heading", 3, "arabic", 18, 0, 1),
        ("حديث", "paragraph", 3, "arabic", 18, 0, 1), ("حديث آخر", "paragraph", 4, "arabic", 18, 0, 1),
        ("• دوسری فصل", "list_item", 4, "urdu", 22, 0x660066, 1),
    )
    assert mark_headings(blocks, styles) == {"promoted": 3, "demoted": 1}
    assert [(b.kind, b.level) for b in blocks] == [
        ("paragraph", None), ("heading", 1), ("heading", 2), ("paragraph", None),
        ("paragraph", None), ("paragraph", None), ("heading", 2)]


def test_cover_lines_and_a_single_large_verse_are_not_titles():
    blocks, styles = make(
        ("کتاب کا نام", "paragraph", 1, "urdu", 80, 0, 1), ("مصنف کا نام", "paragraph", 1, "urdu", 28, 0, 1),
        ("ایک آیت کا ترجمہ", "paragraph", 2, "urdu", 26, 0, 1), (PROSE, "paragraph", 3, "urdu", 18, 0, 3),
        ("جلد دوم", "paragraph", 9, "urdu", 80, 0, 1), ("مصنف کا نام", "paragraph", 9, "urdu", 28, 0, 1),
    )
    mark_headings(blocks, styles)
    assert not any(b.kind == "heading" for b in blocks)


def test_section_title_drops_bullet_and_footnote_marker():
    b = Block(ordinal=0, kind="heading", text="❄ تکییف کی حرمت(1)", lang="ur", direction="rtl", boxes=[],
              annotations=[Annotation("footnote_ref", 16, 17, {"label": "1"})])
    assert b.text[16:17] == "1"
    assert section_title(b) == "تکییف کی حرمت"


def _doc(pattern: str):
    hits = sorted((ROOT / "data").glob(pattern))
    if not hits or not (ROOT / "var/fontbank/index.json").exists():
        pytest.skip(f"{pattern} or the font bank not available")
    return extract_pdf(hits[0], title=hits[0].stem)


def test_waqt_contents():
    doc = _doc("Waqt-ki-Tanzeem.pdf")
    chapters = [s.title for s in doc.sections if s.level == 1]
    assert len(chapters) == 5 and chapters[1] == "۲. سلف اور وقت کی قدر"
    assert doc.stats["heading_tags_ignored"] == 89  # hadith lines tagged Heading 1
    prayer = next(s for s in doc.sections if s.title == "نماز")
    parent = doc.sections[prayer.parent]
    assert parent.title == "شرعی احکام میں توقیت" and doc.sections[parent.parent].title == "۱.وقت کی اہمیت"


def test_titles_with_a_drop_shadow_are_read_once():
    titles = [s.title for s in _doc("Hayaat*.pdf").sections]
    assert "31. کلام وسکوت میں حسنِ انتخاب" in titles  # was 3311.. کلام وسکو ت
