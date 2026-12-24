"""Character-level helpers: direction classes, mirroring, and the two normal forms we store.

`display` text is what the author wrote (NFC, presentation forms folded back to letters).
`search` text is aggressively folded so Arabic/Urdu/Roman-Urdu variants match each other.
"""

from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

# --- direction -------------------------------------------------------------------------------

RTL, LTR, NUM, NEUTRAL = "R", "L", "N", "-"


@lru_cache(maxsize=4096)
def char_class(ch: str) -> str:
    b = unicodedata.bidirectional(ch)
    if b in ("R", "AL"):
        return RTL
    if b == "L":
        return LTR
    if b in ("EN", "AN"):
        return NUM
    return NEUTRAL


def text_class(s: str) -> str:
    """Strong class of a glyph's text (a glyph may map to several characters)."""
    seen_num = False
    for ch in s:
        c = char_class(ch)
        if c in (RTL, LTR):
            return c
        if c == NUM:
            seen_num = True
    return NUM if seen_num else NEUTRAL


@lru_cache(maxsize=4096)
def is_mark(ch: str) -> bool:
    return unicodedata.category(ch) in ("Mn", "Me")


def all_marks(s: str) -> bool:
    return bool(s) and all(is_mark(c) for c in s)


# Explicit table: unicodedata has no "mirror glyph" lookup.
_MIRROR = {
    "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<",
    "«": "»", "»": "«", "‹": "›", "›": "‹",
}


def mirror(s: str) -> str:
    return "".join(_MIRROR.get(c, c) for c in s)


# Separators that keep "7/311" or "2.5" together as one number run.
NUMBER_JOINERS = set("./:,-٫٬")

# --- display normalisation ---------------------------------------------------------------------

_PRESENTATION = re.compile("[\uFB50-\uFDFF\uFE70-\uFEFF]")
# Ligatures that carry meaning as a single sign; keep them in display text.
_KEEP_PRESENTATION = {"\uFDFA", "\uFDFB", "\uFDFD", "\uFD3E", "\uFD3F"}  # ﷺ ﷻ ﷽ ﴾ ﴿


def _fold_presentation(m: re.Match) -> str:
    ch = m.group(0)
    return ch if ch in _KEEP_PRESENTATION else unicodedata.normalize("NFKC", ch)


def letter_forms(s: str) -> str:
    """The letters behind presentation forms (ﲔ is ين, ﻨ is ن): some producers' ToUnicode names the
    drawn form. Signs that mean something as one character (ﷺ ﴾) stay."""
    if not _PRESENTATION.search(s):
        return s
    # ﷲ stays too: whether it includes the alef drawn before it is settled where the line is read.
    return _PRESENTATION.sub(
        lambda m: m[0] if m[0] == "\ufdf2" else _fold_presentation(m).strip() or m[0], s).replace("\u0640", "")


def to_display(s: str) -> str:
    s = _PRESENTATION.sub(_fold_presentation, s)
    s = s.replace("\u00a0", " ")
    s = re.sub(r"[ \t]{2,}", " ", s)
    return unicodedata.normalize("NFC", s).strip()


# --- search normalisation ----------------------------------------------------------------------

_SEARCH_FOLD = str.maketrans(
    {
        # alef family
        "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ٲ": "ا", "ٳ": "ا",
        # yeh family (Arabic yeh, alef maqsura, Farsi/Urdu yeh, yeh barree)
        "ى": "ي", "ی": "ي", "ې": "ي", "ے": "ي", "ۓ": "ي", "ئ": "ي",
        # kaf / heh family
        "ک": "ك", "ڪ": "ك", "ہ": "ه", "ۀ": "ه", "ۂ": "ه", "ھ": "ه", "ة": "ه", "ۃ": "ه",
        "ؤ": "و", "ۄ": "و",
        "ء": None, "ـ": None,  # hamza on the line, tatweel
        "\u200c": None, "\u200d": None, "\u200e": None, "\u200f": None, "\ufeff": None,
        # Roman-Urdu apostrophes: aa'maal == aamaal
        "'": None, "’": None, "‘": None, "ʿ": None, "ʾ": None, "`": None,
    }
)
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_NON_WORD = re.compile(r"[^\w]+", re.UNICODE)


def to_search(s: str) -> str:
    s = unicodedata.normalize("NFKC", s)  # also expands ﷺ / ﷲ into letters
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not is_mark(c))
    s = s.translate(_SEARCH_FOLD).translate(_DIGITS).lower()
    s = _NON_WORD.sub(" ", s).replace("_", " ")
    return " ".join(s.split())


# --- language tagging --------------------------------------------------------------------------

_URDU_ONLY = set("ٹڈڑںھہےۓیۃگچپژک")


def detect_lang(s: str) -> str:
    """Coarse, deterministic language tag: 'ar', 'ur', 'en' (Latin incl. Roman Urdu) or 'mixed'."""
    arabic = latin = urdu_marks = 0
    for ch in s:
        c = char_class(ch)
        if c == RTL:
            arabic += 1
            if ch in _URDU_ONLY:
                urdu_marks += 1
        elif c == LTR:
            latin += 1
    total = arabic + latin
    if not total:
        return "und"
    if arabic / total > 0.85:
        return "ur" if urdu_marks / max(arabic, 1) > 0.03 else "ar"
    if latin / total > 0.85:
        return "en"
    return "mixed"
