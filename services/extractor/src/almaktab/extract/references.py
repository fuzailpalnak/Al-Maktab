"""Deterministic reading of printed references: which work a text is taken from, and its grade.

    [صحيح الجامع 7422] (صحيح)            book    source=صحيح الجامع number=7422 grade=صحيح
    [خ: الرقاق 6481 - م: التوبة 27 - (2757)]  hadith  two items: Bukhari 6481, Muslim 2757
    [مجموع الفتاوى (7/ 483)]              book    volume=7 page=483
    [الملك: 2]                            quran   surah=67 ayah 2-2

Brackets also hold words an editor inserted ([يَا رَبِّ]) and dates ([97 - 161 ه]); those are not
references. `raw` is always the text as printed; the parsed fields are filled only where the
printed form says so, never guessed.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .citations import QURAN_REF, surah_number
from .text import to_search

# The abbreviations of al-Jami' al-Saghir, as these books use them.
SIGLA = {
    "خ": "صحيح البخاري", "م": "صحيح مسلم", "د": "سنن أبي داود", "ت": "سنن الترمذي",
    "ن": "سنن النسائي", "ه": "سنن ابن ماجه", "حم": "مسند أحمد", "ك": "المستدرك للحاكم",
    "خد": "الأدب المفرد", "حب": "صحيح ابن حبان", "طب": "المعجم الكبير للطبراني",
    "طس": "المعجم الأوسط للطبراني", "هب": "شعب الإيمان للبيهقي", "هق": "السنن الكبرى للبيهقي",
}
_SIGLUM = "|".join(sorted(SIGLA, key=len, reverse=True))
_TO_ASCII = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")

_BRACKET = re.compile(r"\[([^\[\]]{2,200})\]")
_PAREN = re.compile(r"\(([^()\[\]]{3,100})\)")
_GRADE = re.compile(r"\s*[(\[]([^()\[\]]{2,60})[)\]]")
_GRADES = ("صحيح", "حسن", "ضعيف", "موقوف", "موضوع", "مرسل", "منكر", "شاذ", "اسناده", "حديث حسن", "حديث صحيح")
# First words of book titles: enough to call a bracket without a number a reference.
_BOOK_WORDS = {"صحيح", "سنن", "مسند", "تفسير", "شرح", "فتح", "فتاوي", "مجموع", "كتاب", "موطا", "مصنف",
               "الصحيحه", "السلسله", "مختصر", "المستدرك", "الحلل", "سير", "حليه", "تيسير", "جامع"}

_ITEM_SPLIT = re.compile(r"\s*[-–،؛]\s*(?=[^\W\d_])")
_VOL_PAGE = re.compile(r"\(?\s*(\d+)\s*/\s*(\d+)\s*\)?")
_VOL = re.compile(r"(?<!\w)ج\s*:?\s*(\d+)")
_PAGE = re.compile(r"(?<!\w)ص\s*:?\s*(\d+)")
_NUMBER = re.compile(r"(?<!\w)(?:رقم|حديث)\s*:?\s*(\d+)")
_SOURCE_END = re.compile(r"\s*(?:[:(\d]|(?<!\w)(?:رقم|ص|ج|تحت)(?=[\s:\d]))")


@dataclass(slots=True)
class Reference:
    kind: str  # quran | hadith | book
    raw: str
    start: int
    end: int
    items: list[dict] = field(default_factory=list)
    grade: str | None = None


def find_references(text: str) -> list[Reference]:
    """`text` with footnote markers blanked out: a "(1)" must not pass for a page number."""
    out: list[Reference] = []
    for m in _BRACKET.finditer(text):
        if ref := _read(text, m):
            out.append(ref)
    taken = [(r.start, r.end) for r in out]
    for m in _PAREN.finditer(text):
        if any(a < m.end() and m.start() < b for a, b in taken):
            continue
        if ref := _read(text, m, paren=True):
            out.append(ref)
    return sorted(out, key=lambda r: r.start)


def _read(text: str, m: re.Match, paren: bool = False) -> Reference | None:
    inner = m.group(1).translate(_TO_ASCII).strip()
    q = QURAN_REF.fullmatch(m.group(0).translate(_TO_ASCII))
    if q and (surah := surah_number(q.group(1))):
        a, b = int(q.group(2)), int(q.group(3) or q.group(2))
        if max(a, b) <= 286:
            return Reference("quran", m.group(0), m.start(), m.end(),
                             [{"surah": surah, "ayah_from": min(a, b), "ayah_to": max(a, b)}])
    if inner.startswith("«"):  # «a quoted title» needs a place in the book, or it is just speech
        if not any(rx.search(inner) for rx in (_VOL_PAGE, _VOL, _PAGE, _NUMBER)):
            return None
    elif not inner[:1].isalpha() or any(c in inner for c in "«»﴿﴾؟!"):
        return None
    siglum = re.match(rf"(?:{_SIGLUM})(?:\s*:|\s+\d|\s+بتحقيق\s)", inner) or (
        not paren and re.match(rf"(?:{_SIGLUM})\s.*\d", inner))
    digits = any(c.isdigit() for c in inner)
    first = (to_search(inner).split() or [""])[0]
    if not siglum and first not in _BOOK_WORDS and (paren or not digits):
        return None
    if paren and not digits:
        return None
    end, grade = m.end(), None
    g = _GRADE.match(text, end)
    if g and to_search(g.group(1)).startswith(_GRADES) and not any(c.isdigit() for c in g.group(1)):
        grade, end = g.group(1).strip(), g.end()
    items = [_item(p) for p in _ITEM_SPLIT.split(inner) if p.strip()]
    kind = "hadith" if any("siglum" in i for i in items) else "book"
    return Reference(kind, text[m.start():end], m.start(), end, items, grade)


def _item(part: str) -> dict:
    part = part.strip()
    out: dict = {}
    s = re.match(rf"({_SIGLUM})(?:\s*:\s*|\s+|$)", part)
    if s:
        out["source"], out["siglum"] = SIGLA[s.group(1)], s.group(1)
        rest = part[s.end():]
        detail = re.split(r"[\d(]", rest, maxsplit=1)[0].strip(" :-،")
        paren = re.search(r"\((\d+)\)\s*$", rest)  # Muslim: running number after the chapter's own
        plain = re.search(r"\d+", rest)
        number = paren.group(1) if paren else plain.group(0) if plain else None
        if detail:
            out["detail"] = detail
        if number:
            out["number"] = number
        return out
    cut = _SOURCE_END.search(part)
    source = part[: cut.start()] if cut else part
    out["source"] = " ".join(source.split()).strip(" :-،«»")
    if vp := _VOL_PAGE.search(part):
        out["volume"], out["page"] = vp.groups()
    else:
        if v := _VOL.search(part):
            out["volume"] = v.group(1)
        if p := _PAGE.search(part):
            out["page"] = p.group(1)
    n = _NUMBER.search(part)
    if n is None and "volume" not in out and "page" not in out:
        n = re.search(r"(\d+)\)?\s*$", part)
    if n:
        out["number"] = n.group(1)
    return out
