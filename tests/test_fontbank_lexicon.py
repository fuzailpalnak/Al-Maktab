"""The lexicon may only *fill in* letters a PDF lost, never swap one word for another."""

from pathlib import Path

import pytest

from almaktab.extract.fontbank import compatible
from almaktab.extract.lexicon import Lexicon, key_of


@pytest.fixture
def lex(tmp_path: Path) -> Lexicon:
    p = tmp_path / "x.lexicon.tsv"
    p.write_text(
        f"{key_of([11946])}\tسے\n"
        f"{key_of([15848])}\tکی\n"
        f"{key_of([5, 6])}\tنیک|کین\n",  # two words draw the same glyphs
        encoding="utf-8",
    )
    return Lexicon(p)


def test_fills_in_lost_letters(lex):
    assert lex.resolve([15848], "ک") == "کی"


def test_rejects_a_different_word(lex):
    # same glyphs, but the PDF's own letters are not inside the candidate
    assert lex.resolve([15848], "ب") is None


def test_ambiguous_glyphs_left_alone(lex):
    assert lex.resolve([5, 6], "ک") is None


def test_unknown_glyphs_left_alone(lex):
    assert lex.resolve([1, 2, 3], "ک") is None


def test_bank_match_requires_every_kept_width_to_agree():
    full = [500, 600, 700, 800]
    assert compatible(full, [0, 600, 0, 800])  # subset zeroed unused glyphs
    assert not compatible(full, [0, 601, 0, 800])  # a different version
    assert not compatible(full, [0, 600, 0])  # different glyph count
    assert not compatible(full, [0, 0, 0, 0])  # nothing to compare
