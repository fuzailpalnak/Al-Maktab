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
    },
    "agaarabesque": {
        "\uf065": "ﷺ",
        "\uf074": "رضي الله عنه",
    },
    "wingdings": {"\uf054": "❄", "\uf0a7": "▪"},
    "wingdingsregular": {"\uf054": "❄", "\uf0a7": "▪"},
    "symbol": {"\uf0b7": "•"},
    "symbolmt": {"\uf0b7": "•"},
}

_PHRASES = re.compile("|".join(sorted(
    {re.escape(v) for t in _FONTS.values() for v in t.values()}, key=len, reverse=True)))


def decode_symbol(font_name: str, text: str) -> str | None:
    """What a symbol-font glyph prints, or None if this is not a known symbol."""
    from .fonts import norm_font_name

    table = _FONTS.get(norm_font_name(font_name.partition("#")[0]))
    return table.get(text) if table else None


def without_symbols(text: str) -> str:
    """Text without the honorifics: they are Arabic in any language, so they must not decide
    the language of a short Urdu or Roman Urdu paragraph."""
    return _PHRASES.sub(" ", text)
