"""Footnote markers stay with the word they follow, and find their note."""

from almaktab.extract.layout import build_lines
from almaktab.extract.model import Annotation, Block, Glyph, PageBox
from almaktab.extract.pipeline import _link_footnotes, _mark_in_titles, _split_label, _whole_markers


def glyphs(text, size, baseline, right, seq):
    """right to left from `right`, each 5 wide"""
    return [Glyph(text=c, gid=1, font="F", size=size, x0=right - 5 * (i + 1), x1=right - 5 * i, y0=0, y1=0,
                  baseline=baseline, seq=seq + i) for i, c in enumerate(text)]


def test_a_marker_before_a_long_reference_in_small_print_stays_in_its_line():
    word = glyphs("القيم", 18, 259.4, 400, 0)
    marker = glyphs(")3(", 11.5, 252.9, 375, 10)  # the block's median size is 14: not small beside that
    reference = glyphs("[الجنائز القدر]", 14, 259.4, 355, 20)
    lines, _ = build_lines([*word, *marker, *reference])
    assert len(lines) == 1
    assert lines[0].sup == {id(g) for g in marker}


def test_a_marker_drawn_before_its_neighbour_stays_in_its_line():
    above = glyphs("عليها", 18, 231.9, 200, 0)  # the last thing drawn before the marker
    marker = glyphs(" )3(", 11.5, 252.9, 380, 10)  # its blank is raised too
    word = glyphs("القيم", 18, 259.4, 400, 20)
    lines, _ = build_lines([*above, *marker, *word, *glyphs("[الجنائز القدر والروم]", 14, 259.4, 355, 30)])
    assert [ln.baseline for ln in lines] == [231.9, 259.4]


def test_numbers_in_a_reference_are_not_markers():
    lines, _ = build_lines([*glyphs("القيم", 18, 100, 400, 0), *glyphs("[30]", 14, 100, 370, 10)])
    assert len(lines) == 1 and not lines[0].sup


def block(ordinal, kind, page=7, **more):
    return Block(ordinal=ordinal, kind=kind, text="متن ۱", lang="ur", direction="rtl",
                 boxes=[PageBox(page, 0, 0, 1, 1)], **more)


def test_a_marker_in_urdu_digits_finds_its_note():
    marker = Annotation("footnote_ref", 4, 5, {"label": "۱"})
    _link_footnotes([block(0, "list_item", annotations=[marker]), block(1, "footnote", label="1")])
    assert marker.data["block"] == 1


def linked(*rows):
    """rows of (kind, page, label); returns what each marker points at"""
    refs = [Annotation("footnote_ref", 4, 5, {"label": label}) if kind != "footnote" else None for kind, _, label in rows]
    _link_footnotes([block(i, kind, page, annotations=[r] if r else [], label=None if r else label)
                     for i, ((kind, page, label), r) in enumerate(zip(rows, refs, strict=True))])
    return [r.data.get("block") for r in refs if r]


def test_numbers_that_start_over_at_the_foot_of_a_page_mean_the_notes_overleaf():
    assert linked(("paragraph", 23, "1"), ("footnote", 23, "1"), ("footnote", 23, "2"), ("paragraph", 23, "2"),
                  ("paragraph", 23, "1"), ("footnote", 24, "1")) == [1, 2, 5]


def test_a_note_referred_to_twice_keeps_both_when_the_next_page_has_its_own():
    assert linked(("paragraph", 23, "1"), ("footnote", 23, "1"), ("paragraph", 23, "1"),
                  ("paragraph", 24, "1"), ("footnote", 24, "1")) == [1, 1, 4]


def test_a_number_at_the_end_of_a_latin_note_is_its_label():
    ref = Annotation("footnote_ref", 16, 17, {"label": "1"})
    assert _split_label("(Lack of Focus) 1", [ref]) == ("1", "(Lack of Focus)", [])


def test_raised_brackets_around_a_plain_number_are_one_marker():
    refs = [Annotation("footnote_ref", 5, 6, {"label": "("}), Annotation("footnote_ref", 7, 8, {"label": ")"})]
    whole, = _whole_markers("العلم(1)", refs)
    assert (whole.start, whole.end, whole.data["label"]) == (5, 8, "(1)")


def test_a_marker_without_a_note_does_not_borrow_the_next_pages():
    assert linked(("paragraph", 20, "1"), ("paragraph", 21, "1"), ("footnote", 21, "1")) == [None, 2]


def test_a_marker_that_is_not_raised_is_found_in_a_title_only_for_a_note_without_one():
    title, note = block(0, "heading"), block(1, "footnote", label="1")
    title.text = "مسارعت (۱) ومبادرت (۲)"
    _mark_in_titles([title, note])
    assert [title.text[a.start : a.end] for a in title.annotations] == ["۱"]
