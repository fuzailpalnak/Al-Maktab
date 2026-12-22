"""Placement of list items by where they are printed (extract/order.py), on made-up blocks."""

from almaktab.extract.model import Glyph
from almaktab.extract.order import misfiled_in_notes, reading_order


def g(page: int, y: float, size: float = 12.0) -> list[Glyph]:
    return [Glyph(text="ب", gid=1, font="f", size=size, x0=0, x1=5, y0=y - 9, y1=y, baseline=y, page=page)]


def test_title_in_a_footnote_moves_to_the_top_of_its_page():
    grouped = {(0, 1): g(5, 100), (0, 2, 0): g(5, 790), (0, 2, 1, 0): g(6, 54, 22), (0, 3): g(6, 77)}
    kinds = {(0, 1): "paragraph", (0, 2, 0): "footnote", (0, 2, 1, 0): "note_list", (0, 3): "paragraph"}
    assert misfiled_in_notes(grouped, kinds, {(0, 2, 1, 0)}) == {(0, 2, 1, 0)}
    kinds[(0, 2, 1, 0)] = "list_item"
    assert reading_order(grouped, kinds, {(0, 2, 1, 0): None}) == [(0, 1), (0, 2, 0), (0, 2, 1, 0), (0, 3)]


def test_a_real_list_inside_a_footnote_stays_there():
    grouped = {(0, 1): g(5, 100), (0, 2, 0): g(5, 770), (0, 2, 1, 0): g(5, 790)}
    kinds = {(0, 1): "paragraph", (0, 2, 0): "footnote", (0, 2, 1, 0): "note_list"}
    assert misfiled_in_notes(grouped, kinds, {(0, 2, 1, 0)}) == set()


def test_items_of_one_list_go_to_their_own_pages():
    grouped = {(0, 1, 0): g(1, 50), (0, 1, 1): g(2, 50), (0, 2): g(1, 90), (0, 3): g(2, 90)}
    kinds = {(0, 1, 0): "list_item", (0, 1, 1): "list_item", (0, 2): "paragraph", (0, 3): "paragraph"}
    lists = {(0, 1, 0): (0, 1), (0, 1, 1): (0, 1)}
    assert reading_order(grouped, kinds, lists) == [(0, 1, 0), (0, 2), (0, 1, 1), (0, 3)]


def test_a_list_beside_a_paragraph_is_not_mixed_into_it():
    grouped = {(0, 1, 0): g(1, 60), (0, 1, 1): g(1, 80), (0, 2): g(1, 50), (0, 3): g(1, 70)}
    kinds = {(0, 1, 0): "list_item", (0, 1, 1): "list_item", (0, 2): "paragraph", (0, 3): "paragraph"}
    lists = {(0, 1, 0): (0, 1), (0, 1, 1): (0, 1)}
    assert reading_order(grouped, kinds, lists) == sorted(grouped)


def test_item_above_a_table_stays_out_of_it_and_a_last_item_stays_last():
    grouped = {(0, 1): g(1, 50), (0, 2, 0, 0): g(1, 90), (0, 2, 0, 1): g(1, 90), (0, 5, 0): g(1, 70), (0, 0, 0): g(1, 200)}
    kinds = {(0, 1): "paragraph", (0, 2, 0, 0): "table_cell", (0, 2, 0, 1): "table_cell",
             (0, 5, 0): "list_item", (0, 0, 0): "list_item"}
    lists = {(0, 5, 0): None, (0, 0, 0): None}
    assert reading_order(grouped, kinds, lists) == [(0, 1), (0, 5, 0), (0, 2, 0, 0), (0, 2, 0, 1), (0, 0, 0)]
