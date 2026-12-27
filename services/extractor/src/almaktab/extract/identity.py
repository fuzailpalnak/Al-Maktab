"""Which passages are the same text: the hadith of the 73 sects is one text in every book that prints it.

Books differ in harakat, in how much of the chain they print and in the words that introduce a
quotation, so the wording is compared, not the reference: most copies carry no common number.
Two passages are the same text when most of their three-word groups agree. A verse is also known by
its place in the Quran, which allows one copy to quote only part of it.

Everything here is pure; storage/repository.py finds the candidates in the database.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from hashlib import blake2b

from .text import to_search

SIZE = 3
SAME = 0.6        # share of the longer text's word groups that both have
SAME_VERSE = 0.5  # share of the shorter one's, when both are marked as the same verse

# Said about people, not part of the text; and common enough to make strangers look alike.
_HONORIFICS = re.compile(
    r"\b(?:صلي الله عليه و ?سلم|عليه (?:الصلاه و ?)?السلام|رضي الله (?:تعالي )?عن(?:ه|ها|هم|هما|هن)|رحم(?:ه|ها|هم) الله)\b")
_OPENING = re.compile(r"^(?:و ?)?قال (?:الله (?:تعالي|عز وجل) |تعالي |رسول الله |النبي |عز وجل )?")

_GODS_WORDS = re.compile(r"(?:و ?)?(?:قال|يقول) (?:الله (?:تعالي|عز وجل)|تعالي|عز وجل|سبحانه)\b")


@dataclass(frozen=True, slots=True)
class Verse:
    surah: int
    ayah_from: int
    ayah_to: int


def core(folded: str) -> str:
    """The words compared: without honorifics and without قال تعالى and the like."""
    text = " ".join(_HONORIFICS.sub(" ", folded).split())
    return _OPENING.sub("", text + " ").strip() or text


def shingles(words: str) -> list[int]:
    w = words.split()
    groups = {" ".join(w[i:i + SIZE]) for i in range(max(1, len(w) - SIZE + 1))}
    return sorted(int.from_bytes(blake2b(g.encode(), digest_size=8).digest(), signed=True) for g in groups)


def verse_of(references: list[dict], text: str) -> Verse | None:
    """The verse a passage is: God's words and nothing else, with one reference to one place in the
    Quran. A scholar's words that quote a verse are a text of their own."""
    if len(references) != 1 or references[0]["kind"] != "quran" or len(references[0]["items"]) != 1:
        return None
    if not _GODS_WORDS.match(to_search(text[:80])) and not text.lstrip().startswith(("﴿", "﴾")):
        return None
    i = references[0]["items"][0]
    return Verse(i["surah"], i["ayah_from"], i["ayah_to"])


def likeness(a: set[int], b: set[int], same_verse: bool = False) -> float:
    """0 when they are different texts, else how alike they are, up to 1."""
    if not a or not b:
        return 0.0
    both = len(a & b)
    share = both / max(len(a), len(b))
    if share >= SAME:
        return share
    if same_verse and both / min(len(a), len(b)) >= SAME_VERSE:
        return share or 0.01
    return 0.0
