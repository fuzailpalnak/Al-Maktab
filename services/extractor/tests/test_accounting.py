"""Glyph accounting and the ordered, stream-based verification.

Unit tests use synthetic glyphs; corpus tests run on data/ (skipped when absent)."""

import unicodedata
from collections import Counter
from pathlib import Path

import pytest

from almaktab.extract import pipeline
from almaktab.extract.fonts import SPACE, FontRegistry
from almaktab.extract.layout import Unit
from almaktab.extract.ledger import Ledger
from almaktab.extract.model import Glyph
from almaktab.extract.text import all_marks, text_class
from almaktab.extract.verify import _pdf_tokens, mark_owners

DATA = Path(__file__).resolve().parent.parent / "data"
BANK = Path(__file__).resolve().parent.parent / "var" / "fontbank" / "index.json"


# --- ledger ------------------------------------------------------------------------------------


def test_ledger_balances_and_reports_lost_pages():
    led = Ledger()
    led.draw(1, 100)
    led.add(1, "emitted", 90)
    led.add(1, "artifact", 10)
    led.draw(2, 50)
    led.add(2, "rotated", 50)
    assert led.unbalanced() == {}
    s = led.summary(page_count=3)
    assert [p["page"] for p in s["pages_lost"]] == [2]
    assert s["pages_without_text"] == [3]
    assert s["coverage"] == round(1 - 50 / 140, 4)  # artifacts are not text


def test_ledger_detects_unfiled_glyphs():
    led = Ledger()
    led.draw(1, 10)
    led.add(1, "emitted", 9)
    assert led.unbalanced() == {1: (10, 9)}


def test_ledger_move_refiles_furniture():
    led = Ledger()
    led.draw(1, 5)
    led.add(1, "emitted", 5)
    led.move(Counter({(1, "emitted"): 5}), "furniture")
    assert led.pages[1]["emitted"] == 0 and led.pages[1]["furniture"] == 5


# --- mark ownership from the content stream ------------------------------------------------------


class _TextFonts:
    """Classifies marks by text only, as for a font without GDEF."""

    def is_mark(self, g):
        return all_marks(g.text)

    def is_mark_gid(self, _font, _gid):
        return None


def _g(text, gid, seq, x):
    return Glyph(text, gid, "F", 10.0, x, x + 5, 0, 10, 10, seq=seq, ox=x)


def test_a_mark_belongs_to_the_glyph_drawn_right_after_it():
    # stream: kasra, [بآ ligature], space, ا  (the kasra sits under بآ)
    kasra, ba, space, alef = _g("ِ", 202, 1, 35), _g("بآ", 981, 2, 34), _g(" ", 3, 3, 39), _g("ا", 166, 4, 42)
    # our layout wrongly attached the kasra to ا
    units = [Unit(ba, "بآ", text_class("بآ")), Unit(space, " ", "-"),
             Unit(alef, "اِ", text_class("ا"), mark_glyphs=[kasra])]
    owners = mark_owners(units, _TextFonts())
    assert owners.owner[id(kasra)] == id(ba)
    tokens, stray = _pdf_tokens([units[2]], owners, _TextFonts(), set())
    assert stray == [kasra], "a mark whose letter is outside the word must be reported"
    tokens, stray = _pdf_tokens([units[0]], owners, _TextFonts(), set())
    assert not stray and tokens[0].sig == ((202,), 981)


# --- corpus -----------------------------------------------------------------------------------------


def _extract(pattern: str):
    if not BANK.exists():
        pytest.skip("font bank not built (almaktab fontbank ...)")
    hits = sorted(DATA.glob(pattern))
    if not hits:
        pytest.skip(f"{pattern} not available")
    return pipeline.extract_pdf(hits[0], title=hits[0].stem)


@pytest.fixture(scope="module")
def usool():
    return _extract("Usool*.pdf")


def test_every_drawn_glyph_is_accounted_for(usool):
    s = usool.stats
    assert s["unbalanced_pages"] == {}
    assert sum(v for k, v in s["glyphs"].items() if k != "drawn") == s["glyphs"]["drawn"]


def test_lost_pages_are_reported_not_hidden():
    doc = _extract("00 This*.pdf")
    lost = {p["page"] for p in doc.stats["pages_lost"]}
    assert set(range(280, 290)) <= lost  # rotated legacy-encoded pages: no text recovered yet
    assert doc.stats["coverage"] < 0.9
    assert any("lost" in r for r in doc.stats["needs_review"])


def test_ligature_mapped_to_space_and_kerned_space(usool):
    t = unicodedata.normalize("NFC", "\n".join(b.text for b in usool.blocks))
    assert unicodedata.normalize("NFC", "كَذَّبُوا بِآيَاتِنَا") in t  # بآ glyph had ToUnicode " "
    assert unicodedata.normalize("NFC", "الْخَاسِرُونَ") in t
    assert "الْخَاسِرُو نَ" not in t  # a space drawn under the final ن is not a word break
    assert "تعالیٰ" in t  # the font's لیٰ ligature draws its own khari zabar


def test_verification_catches_a_lost_ligature(monkeypatch):
    """Undo the بآ fix: the word must now fail, where the old multiset check passed it."""
    real = FontRegistry.resolve_space

    def old_resolve_space(self, font_name, gid, width):
        return SPACE if gid == 981 and "traditionalarabic" in self.key(font_name) else real(
            self, font_name, gid, width)

    monkeypatch.setattr(FontRegistry, "resolve_space", old_resolve_space)
    failed: list[str] = []
    check_run = pipeline.check_run

    def spy(run, script, owners, fonts):
        c = check_run(run, script, owners, fonts)
        if c.status == "failed":
            failed.append("".join(u.text for u in reversed(run)))
        return c

    monkeypatch.setattr(pipeline, "check_run", spy)
    _extract("Usool*.pdf")
    failed = [unicodedata.normalize("NFC", w) for w in failed]
    assert unicodedata.normalize("NFC", "كَذَّبُواِ") in failed  # the kasra drawn before بآ is a stray
    assert any("يَاتِنَا" in w for w in failed)  # the بآ glyph is part of its word, spelled as a space
