"""Symbol fonts: private-use code points whose glyph is a whole phrase or a bullet.

The books write honorifics (رحمه الله, رضي الله عنه, ﷺ ...) with one glyph of a symbol font.
Its ToUnicode value is a private-use code point, which means nothing outside that font: stored
as is, it displays as an empty box and cannot be searched. The table below was read off the
printed glyphs. It is keyed by font, because the same code means different things in different
fonts (F074 is رضي الله عنه in AGA Arabesque and رحمهما الله in the KFGQPC font).

Phrases are spelled out in letters, not as Unicode's single-character honorifics (U+FD40...):
almost no installed font draws those. ﷺ (U+FDFA) is widely supported and is kept as one sign.
"""

from __future__ import annotations

import re

_FONTS: dict[str, dict[str, str]] = {
    "kfgqpcarabicsymbols01": {
        "\uf068": "رضي الله عنه",
        "\uf069": "رضي الله عنها",
        "\uf06a": "رضي الله عنهم",
        "\uf06b": "رضي الله عنهما",
        "\uf06e": "عليه السلام",
        "\uf072": "رحمه الله",
        "\uf074": "رحمهما الله",
        "\uf075": "رحمها الله",
    },
    "alqalamquran": {},  # known by drawing: named U+0613 and U+0611, but it draws whole phrases
    "agaarabesque": {
        "\uf065": "ﷺ",
        "\uf074": "رضي الله عنه",
        "\uf040": "❄",
    },
    "wingdings": {"\uf054": "❄", "\uf0a7": "▪"},
    "wingdingsregular": {"\uf054": "❄", "\uf0a7": "▪"},
    "symbol": {"\uf0b7": "•"},
    "symbolmt": {"\uf0b7": "•"},
}

# Traditional Arabic before 2007 numbers the lowered vowels it sets over some letters with private
# codes, and its ToUnicode hands them on. Read off printed words (رَبِّ, سِتًّا, عَلِيٌّ).
VOWEL_CODES = dict(zip(
    "\ue820\ue821\ue822\ue823\ue824\ue825\ue826\ue827\ue828\ue829\ue82a\ue82b\ue82c",
    ("\u064e", "\u064f", "\u0652", "\u064b", "\u064c", "\u0651", "\u0650", "\u064d",
     "\u0651\u064e", "\u0651\u064f", "\u0651\u064b", "\u0651\u064c", "\u0651\u0650"), strict=True))

# The same phrases by glyph outline (`fontbank.outline_hashes`), read off the printed glyphs, for
# PDFs whose codes are the producer's own or missing.
DRAWINGS: dict[str, str] = {
    # AGA Arabesque
    "3f9b6b256927": "ﷺ",
    "c5eaa284e97f": "ﷺ",  # the same words stacked from the top down
    "566dcd426a44": "رضي الله عنه",
    "8c998f660f5d": "عليه السلام",
    "cc3af181fa4a": "رضي الله عنهم",
    # KFGQPC Arabic Symbols 01
    "59e95d0bc9c0": "رضي الله عنه",
    "f5e17fac6737": "رضي الله عنها",
    "6b4eb7c54c08": "رضي الله عنهما",
    "f33d9547589b": "رحمه الله",
    # Al Qalam Quran
    "180d807a5b9c": "رضي الله عنه",
    "49452e8ab1eb": "عليه السلام",
}

_PHRASES = re.compile("|".join(sorted(
    {re.escape(v) for t in (*_FONTS.values(), DRAWINGS) for v in t.values()}, key=len, reverse=True)))


def decode_symbol(font_name: str, text: str) -> str | None:
    """What a symbol-font glyph prints, or None if this is not a known symbol."""
    from .fonts import norm_font_name

    table = _FONTS.get(norm_font_name(font_name.partition("#")[0]))
    return table.get(text) if table else None


def decode_vowel(font_name: str, text: str) -> str:
    """`text` with Traditional Arabic's private vowel codes replaced by the vowels."""
    if not any(c in VOWEL_CODES for c in text) or not font_name.lower().startswith("traditionalarabic"):
        return text
    return "".join(VOWEL_CODES.get(c, c) for c in text)


def is_symbol_font(font_name: str) -> bool:
    from .fonts import norm_font_name

    return norm_font_name(font_name.partition("#")[0]) in _FONTS


def without_symbols(text: str) -> str:
    """Text without the honorifics: they are Arabic in any language, so they must not decide
    the language of a short Urdu or Roman Urdu paragraph."""
    return _PHRASES.sub(" ", text)
