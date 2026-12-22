"""Deterministic recognition of Quran passages and their citations.

    ﴿ ... ﴾ [النحل: 97]      ->  quran span + quran_ref {surah: 16, ayah_from: 97, ayah_to: 97}
    [سورۃ الفاتحہ: 6، 7]     ->  quran_ref {surah: 1, ayah_from: 6, ayah_to: 7}
"""

from __future__ import annotations

import re

from .model import Annotation
from .text import to_search

SURAHS = (
    "الفاتحة البقرة آل_عمران النساء المائدة الأنعام الأعراف الأنفال التوبة يونس هود يوسف الرعد إبراهيم "
    "الحجر النحل الإسراء الكهف مريم طه الأنبياء الحج المؤمنون النور الفرقان الشعراء النمل القصص العنكبوت "
    "الروم لقمان السجدة الأحزاب سبأ فاطر يس الصافات ص الزمر غافر فصلت الشورى الزخرف الدخان الجاثية "
    "الأحقاف محمد الفتح الحجرات ق الذاريات الطور النجم القمر الرحمن الواقعة الحديد المجادلة الحشر "
    "الممتحنة الصف الجمعة المنافقون التغابن الطلاق التحريم الملك القلم الحاقة المعارج نوح الجن المزمل "
    "المدثر القيامة الإنسان المرسلات النبأ النازعات عبس التكوير الانفطار المطففين الانشقاق البروج الطارق "
    "الأعلى الغاشية الفجر البلد الشمس الليل الضحى الشرح التين العلق القدر البينة الزلزلة العاديات القارعة "
    "التكاثر العصر الهمزة الفيل قريش الماعون الكوثر الكافرون النصر المسد الإخلاص الفلق الناس"
).split()
assert len(SURAHS) == 114

_ALIASES = {
    "براءة": 9, "بني اسرائيل": 17, "المؤمن": 40, "حم السجدة": 41, "القتال": 47, "الدهر": 76,
    "الانشراح": 94, "اللهب": 111, "تبت": 111, "التوحيد": 112,
}


def _key(name: str) -> str:
    k = to_search(name)
    for prefix in ("سوره ", "سورت "):
        k = k.removeprefix(prefix)
    return k


SURAH_INDEX: dict[str, int] = {_key(n.replace("_", " ")): i for i, n in enumerate(SURAHS, start=1)}
SURAH_INDEX.update({_key(k): v for k, v in _ALIASES.items()})
# Allow names written without the article (نحل, فاتحه).
for _k, _v in list(SURAH_INDEX.items()):
    if _k.startswith("ال") and len(_k) > 3:
        SURAH_INDEX.setdefault(_k[2:], _v)

_D = "0-9٠-٩۰-۹"
_TO_ASCII = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
QURAN_SPAN = re.compile(r"[﴾﴿]([^﴾﴿]{1,4000})[﴾﴿]")
QURAN_REF = re.compile(
    rf"[\[\(]\s*([^\[\]\(\):\d٠-٩۰-۹]{{1,40}}?)\s*[:：]?\s*([{_D}]+)(?:\s*[-–،,]\s*([{_D}]+))?\s*[\]\)]"
)


def surah_number(name: str) -> int | None:
    return SURAH_INDEX.get(_key(name))


def find_quran(text: str) -> list[Annotation]:
    out: list[Annotation] = []
    for m in QURAN_SPAN.finditer(text):
        out.append(Annotation("quran", m.start(), m.end()))
    for m in QURAN_REF.finditer(text):
        surah = surah_number(m.group(1))
        if not surah:
            continue
        a = int(m.group(2).translate(_TO_ASCII))
        b = int(m.group(3).translate(_TO_ASCII)) if m.group(3) else a
        if a > 286 or b > 286:
            continue
        out.append(Annotation("quran_ref", m.start(), m.end(),
                              {"surah": surah, "ayah_from": min(a, b), "ayah_to": max(a, b)}))
    return out
