"""Folding cases shared with the Node API, which must fold queries exactly as we fold the index."""

import json
from pathlib import Path

from almaktab.extract.text import to_search

FIXTURE = Path(__file__).resolve().parents[3] / "packages" / "contracts" / "fixtures" / "search-folding.json"


def test_shared_folding_cases():
    for text, folded in json.loads(FIXTURE.read_text(encoding="utf-8"))["cases"]:
        assert to_search(text) == folded, text
