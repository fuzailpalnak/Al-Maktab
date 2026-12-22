"""Shared test setup. The font bank lives at the repository root, wherever pytest is started from."""

import os
from pathlib import Path

os.environ.setdefault("ALMAKTAB_FONTBANK_DIR", str(Path(__file__).resolve().parents[3] / "var" / "fontbank"))
