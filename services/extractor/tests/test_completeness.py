"""The checks for content that never reached the text (extract/completeness.py)."""

from pathlib import Path

import pymupdf
import pytest

from almaktab.extract.completeness import check_pages, file_dropped_text, may_be_title, page_ink
from almaktab.extract.ledger import Ledger
from almaktab.extract.pipeline import extract_pdf

ROOT = Path(__file__).resolve().parents[3]


def boxes(page):
    return [c[3] for s in page.get_texttrace() for c in s["chars"]]


def picture(w=200, h=30) -> bytes:
    """A picture with ink of its own."""
    doc = pymupdf.open()
    page = doc.new_page(width=w, height=h)
    page.insert_text((5, h - 8), "Title saved as a picture", fontsize=14)
    return page.get_pixmap().tobytes("png")


def draw_letters_as_shapes(page, x=80, y=300, n=12):
    for i in range(n):
        shape = page.new_shape()
        shape.draw_circle((x + 16 * i, y), 5)
        shape.draw_circle((x + 16 * i, y), 2)
        shape.finish(fill=(0, 0, 0), color=None, even_odd=True)
        shape.commit()


@pytest.fixture
def page():
    doc = pymupdf.open()
    p = doc.new_page()
    p.insert_text((72, 100), "Plain text of an ordinary page", fontsize=12)
    return p


def test_text_rules_boxes_and_pointer_lines_are_explained(page):
    page.draw_rect((60, 80, 400, 110), color=(0, 0, 0))
    page.draw_line((60, 700), (300, 700))
    page.draw_line((100, 200), (300, 260), color=(1, 0, 0))
    ink = page_ink(page, boxes(page))
    assert (ink.edges, ink.pictures) == (0, [])


@pytest.mark.parametrize("rotation", [0, 90])
def test_letters_drawn_as_shapes_are_unread(page, rotation):
    draw_letters_as_shapes(page)
    page.set_rotation(rotation)
    ink = page_ink(page, boxes(page))
    assert ink.edges and ink.cause == "shapes"
    assert page.rotation == rotation


def test_ink_no_glyph_accounts_for_is_unread(page):
    assert page_ink(page, []).cause == "unknown"


def test_scan_with_a_typed_page_number_is_unread():
    doc = pymupdf.open()
    p = doc.new_page()
    p.insert_image(p.rect, stream=picture(300, 420), keep_proportion=False)
    p.insert_text((300, 820), "12", fontsize=10)
    assert page_ink(p, boxes(p)).cause == "page image"


def test_a_title_saved_as_a_picture_is_listed_and_decoration_is_not():
    doc = pymupdf.open()
    for i in range(6):
        p = doc.new_page()
        p.insert_image((500, 20, 560, 50), stream=picture())  # a logo on every page
        if i == 2:
            p.insert_image((72, 100, 300, 130), stream=picture())
    out = check_pages(doc, Ledger())
    assert out["pages_with_pictures"] == [{"page": 3, "pictures": 1, "may_be_titles": 1}]
    assert may_be_title((72, 100, 300, 130)) and not may_be_title((72, 100, 200, 230))


def test_picture_behind_text_is_its_shadow(page):
    page.insert_image((70, 86, 250, 106), stream=picture(), keep_proportion=False, overlay=False)
    assert page_ink(page, boxes(page)).pictures == []


def test_text_outside_the_tree_is_furniture_only_if_it_looks_the_part():
    led = Ledger()

    def line(page, text, y):
        for c in text:
            led.draw(page)
            led.add(page, "artifact")
            led.artifacts.append((page, c, y))

    for p in range(1, 11):
        line(p, "Running head", 20)
        line(p, f"| {p} |", 800)
    line(1, "iv", 700)
    line(4, "Chapter one", 40)  # the running title of a short chapter
    line(9, "Tea Break 15 mins", 300)
    assert file_dropped_text(led, 10, {"Chapterone"}) == len("Tea Break 15 mins")
    assert led.pages[9]["dropped"] == 17 and led.unbalanced() == {}


def test_page_without_text_but_with_ink_counts_as_lost():
    s = Ledger().summary(2, unread=[{"page": 2, "cause": "shapes", "edges": 900}])
    assert s["pages_lost"] == [{"page": 2, "text_glyphs": 0, "cause": "shapes"}]
    assert s["pages_without_text"] == [1, 2]


def test_table_dropped_from_a_real_book_is_reported():
    path = ROOT / "data" / "Usool-e-Hidaayat.pdf"
    if not path.exists():
        pytest.skip("Usool-e-Hidaayat.pdf not available")
    s = extract_pdf(path).stats
    assert [p["page"] for p in s["pages_lost"]] == [73]  # a timetable tagged as page furniture
    assert 11 in {p["page"] for p in s["pages_with_pictures"] if p["may_be_titles"]}
    assert s["pages_unread_ink"] == [] and s["unbalanced_pages"] == {}
    assert any("dropped" in r for r in s["needs_review"])
