"""Plausibility of the structure (extract/structure.py)."""

from pathlib import Path

import pymupdf
import pytest

from almaktab.extract import glyphs, pipeline
from almaktab.extract.model import Annotation, Block, PageBox
from almaktab.extract.structure import check_structure, structure_reasons

ROOT = Path(__file__).resolve().parents[3]


def make(*rows):
    """rows of (kind, level, page, text[, label])"""
    return [Block(i, r[0], r[3], "ur", "rtl", [PageBox(r[2], 0, 0, 1, 1)], level=r[1],
                  label=r[4] if len(r) > 4 else None) for i, r in enumerate(rows)]


def book(titles=10):
    return make(*[row for i in range(1, titles + 1) for row in (
        ("heading", 1, i, f"{i}. باب"), ("paragraph", None, i, "عام متن " * 30))])


def test_a_sound_book_raises_nothing():
    assert structure_reasons(check_structure(book(), 30, [("1. باب", 1)])) == []


def test_body_lines_taken_for_titles():
    blocks = make(*[("heading", 1, i, "عام متن کی ایک سطر") for i in range(20)],
                  ("paragraph", None, 21, "عام متن " * 30))
    assert "implausible" in structure_reasons(check_structure(blocks, 30, []))[0]


def test_long_book_without_titles():
    blocks = make(("paragraph", None, 1, "متن"))
    assert structure_reasons(check_structure(blocks, 50, [])) == ["no titles found"]
    assert structure_reasons(check_structure(blocks, 5, [])) == []


def test_levels_and_numbers_that_skip():
    s = check_structure(make(
        ("heading", 1, 1, "۱. باب"), ("heading", 3, 2, "1. فصل"), ("heading", 3, 3, "2. فصل"),
        ("heading", 1, 4, "۲. باب"), ("heading", 3, 5, "1. فصل"),  # numbering starts over: no gap
        ("heading", 1, 6, "۴. باب")), 10, [])
    assert s["level_skips"] == [2, 5]
    assert s["title_number_gaps"] == [{"page": 6, "after": 2, "next": 4}]


def test_footnotes_without_partner_and_missing_numbers():
    blocks = make(("paragraph", None, 1, "متن12"), ("footnote", None, 1, "نوٹ", "1"),
                  ("footnote", None, 1, "نوٹ", "3"))
    blocks[0].annotations = [Annotation("footnote_ref", 3, 4, {"label": "1", "block": 1}),
                             Annotation("footnote_ref", 4, 5, {"label": "2"})]
    s = check_structure(blocks, 1, [])
    assert s["markers_without_note"] == [{"page": 1, "label": "2"}]
    assert s["notes_without_marker"] == [{"page": 1, "label": "3"}]
    assert s["note_number_gaps"] == [{"page": 1, "after": 1, "next": 3}]


def test_titles_are_compared_with_bookmarks():
    s = check_structure(book(), 30, [("1. باب", 1), ("گم شدہ فصل", 5)])
    assert s["bookmarks"] == {"entries": 2, "missing": [{"title": "گم شدہ فصل", "page": 5}]}
    assert any("bookmarks" in r for r in structure_reasons(s))


def test_honorifics_do_not_count_in_a_comparison():
    s = check_structure(make(("heading", 1, 1, "نبی ﷺ کی اطاعت")), 1, [("نبی ( کی اطاعت", 1)])
    assert s["bookmarks"]["missing"] == []


def test_titles_are_compared_with_the_printed_contents_page():
    names = ["توحید", "رسالت", "آخرت", "تقدیر", "علم", "عمل"]
    contents = [("paragraph", None, 2, f"{n} ........ {5 * i + 5}") for i, n in enumerate(names)]
    titles = [("heading", 1, 5 * i + 9, n) for i, n in enumerate(names[:-1])]
    s = check_structure(make(*contents, *titles), 40, [])
    assert s["contents_page"] == {"entries": 6, "missing": [{"title": "عمل"}]}


def test_bulleted_lines_left_as_paragraphs():
    s = check_structure(make(("paragraph", None, 7, "• نکتہ")), 10, [])
    assert s["bulleted_paragraphs"] == [7]


def test_real_book_read_without_its_tags_is_flagged(monkeypatch):
    path = ROOT / "data" / "Waqt-ki-Tanzeem.pdf"
    if not path.exists():
        pytest.skip("Waqt-ki-Tanzeem.pdf not available")
    collect = pipeline._collect
    monkeypatch.setattr(pipeline, "_collect", lambda doc, _tagged, fonts, led: collect(doc, False, fonts, led))
    monkeypatch.setattr(glyphs, "STRUCT_FLAGS", glyphs.STRUCT_FLAGS & ~pymupdf.TEXT_COLLECT_STRUCTURE)
    assert any("implausible" in r for r in pipeline.extract_pdf(path).stats["needs_review"])
