"""Which blocks are section titles, judged by how they are printed.

Word's heading tags follow the paragraph style an author happened to use, not what the page
shows: one book has its hadith lines tagged Heading 1 and its real titles as bullets, and most
books tag some titles and miss others. On paper the titles are plain to see: the Urdu ones are
set larger than the book's Urdu text, and a book sets all titles of one rank alike.

Rules, in terms of a block's dominant font, size and colour:
  * a title is short, and set in a Nastaleeq font clearly larger than the Urdu body text, or of
    body size but numbered and in a colour the body does not use; or in an Arabic font of at
    least body size in such a colour;
  * its style occurs more than once, or it is numbered or bulleted: a book's opening verse is
    large too, but there is only one;
  * covers (the first page, and pages repeating a line of it) carry no section titles;
  * a tagged heading whose style is mostly used for ordinary text is ordinary text, and so is one set
    like most of the book's Arabic (one book tags every line of its hadiths), or on the cover.
Levels follow size, a bulleted title ranking below a plain one of about its size, and one printed
on a coloured band above it.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from itertools import pairwise
from statistics import median

from .fonts import FontRegistry, norm_font_name
from .model import Block, Glyph, PageBox
from .text import NUM, RTL, text_class

LARGER = 1.08     # title size / Urdu body size: the smallest seen is 24 / 22.1
BODY_SHARE = 0.1  # without Urdu prose, the body size is the smallest with this share of the Urdu
SAME_RANK = 1.12  # sizes this close, in one colour, are one rank (authors shrink long titles)
SAME_BAND = 1.25  # titles on a band look alike whatever their size, so allow them more
MAX_CHARS = 160
MAX_LINES = 3
LINE_GAP = 2.2    # of the size: Nastaleeq titles are set with wide leading

_BULLET = re.compile(r"^[•❄▪]\s*")
_NUMBER = re.compile(r"^[0-9٠-٩۰-۹]+\s*[.\-۔)]")


@dataclass(slots=True)
class Style:
    script: str  # "urdu" (a Nastaleeq font), "arabic" (another Arabic-script font) or "other"
    font: str
    size: float
    color: int
    lines: int
    band: bool = False  # printed on a filled band across the text


def on_band(box: PageBox, fills: list[tuple[float, float, float, float]], page_width: float) -> bool:
    """Whether one of a page's filled rectangles (x0, y0, x1, y1) is a band behind this title: as
    wide as the text column and little higher than the title itself, unlike a page background."""
    mid = (box.y0 + box.y1) / 2
    return any(x1 - x0 >= 0.5 * page_width and x0 <= box.x0 + 1 and x1 >= box.x1 - 1
               and y0 <= mid <= y1 and y1 - y0 <= 2 * (box.y1 - box.y0)
               for x0, y0, x1, y1 in fills)


def style_of(glyphs: list[Glyph], fonts: FontRegistry) -> Style | None:
    drawn = [g for g in glyphs if g.text.strip() and g.note not in ("dot", "symbol")]
    letters = [g for g in drawn if any(c.isalpha() for c in g.text)] or drawn
    if not letters:
        return None
    (font, size, color), _ = Counter((g.font, round(g.size, 1), g.color) for g in letters).most_common(1)[0]
    name = norm_font_name(font.partition("#")[0])
    if "nastal" in name or fonts.dotted_letters(font) is not None:
        script = "urdu"
    else:
        script = "arabic" if any(text_class(g.text) == RTL for g in letters) else "other"
    lines = 0
    last = None
    for y in sorted(g.baseline for g in letters if g.size >= 0.8 * size):
        if last is None or y - last > 0.8 * size:
            lines += 1
            last = y
    return Style(script, name, size, color, lines)


def join_wrapped_titles(grouped: dict[tuple, list[Glyph]], fonts: FontRegistry) -> set[tuple]:
    """Untagged PDFs: MuPDF makes a block of every line of a widely spaced title. Join such lines
    (same large type and colour, close below one another, not numbered) before the text is built.
    Changes `grouped`; returns the keys that were merged away."""
    styles = {k: style_of(g, fonts) for k, g in grouped.items()}
    sizes: Counter[float] = Counter()
    for k, s in styles.items():
        if s and s.script != "other":
            sizes[s.size] += len(grouped[k])
    if not sizes:
        return set()
    body = sizes.most_common(1)[0][0]
    gone: set[tuple] = set()
    prev: tuple | None = None
    for key in sorted(grouped):
        s, p = styles[key], styles.get(prev) if prev is not None else None
        if (s and p and s.script != "other" and s.size > 1.15 * body
                and (s.size, s.color) == (p.size, p.color)
                and grouped[key][0].page == grouped[prev][0].page
                and not _starts_with_number(grouped[key])
                and _gap(grouped[prev], grouped[key]) <= LINE_GAP * s.size):
            grouped[prev].extend(grouped.pop(key))
            gone.add(key)
            continue
        prev = key
    return gone


def _starts_with_number(glyphs: list[Glyph]) -> bool:
    top = min(g.baseline for g in glyphs)
    line = [g for g in glyphs if g.baseline - top < 0.5 * g.size and g.text.strip() and g.note != "dot"]
    return bool(line) and text_class(max(line, key=lambda g: g.x0).text) == NUM


def _gap(a: list[Glyph], b: list[Glyph]) -> float:
    return min(g.baseline for g in b) - max(g.baseline for g in a)


def mark_headings(blocks: list[Block], styles: dict[int, Style]) -> dict[str, int]:
    """Set kind and level of every title, and take the heading kind from blocks that are not.
    `styles` is keyed by id(block). Returns what changed, for the statistics."""
    texts = [b for b in blocks if b.kind != "footnote" and id(b) in styles]
    covers = _cover_pages(texts)
    urdu: Counter[float] = Counter()
    prose: Counter[float] = Counter()
    everything: Counter[float] = Counter()
    arabic: Counter[tuple[float, int]] = Counter()
    for b in texts:
        s = styles[id(b)]
        if s.script == "other" or b.page_start in covers:
            continue
        everything[s.size] += len(b.text)
        if s.script == "arabic":
            arabic[(s.size, s.color)] += len(b.text)
        else:
            urdu[s.size] += len(b.text)
            if len(b.text) > MAX_CHARS / 2 and s.lines > 1:
                prose[s.size] += len(b.text)
    if prose:
        body_size = prose.most_common(1)[0][0]
    else:  # an Arabic book with Urdu titles and a few Urdu lines
        body_size = min((z for z, n in urdu.items() if n >= BODY_SHARE * urdu.total()), default=0.0)
        if body_size == max(urdu, default=0.0):  # titles only: measure them against the Arabic
            body_size = everything.most_common(1)[0][0] if everything else 0.0
    arabic_size, arabic_color = arabic.most_common(1)[0][0] if arabic else (0.0, 0)

    colors: Counter[int] = Counter()
    for b in texts:
        if styles[id(b)].script != "other" and b.page_start not in covers:
            colors[styles[id(b)].color] += len(b.text)
    body_colors = {c for c, n in colors.items() if n >= 0.2 * colors.total()}

    def looks_like_title(b: Block, s: Style) -> bool:
        if len(b.text) > MAX_CHARS or s.lines > MAX_LINES or b.page_start in covers:
            return False
        if not any(c.isalpha() for c in b.text) or re.fullmatch(r"\(.*\)", b.text):
            return False  # an ornament, or the subtitle of the title above
        if s.script == "urdu":
            return s.size >= LARGER * body_size or (
                s.color not in body_colors and s.size >= 0.95 * body_size and bool(_NUMBER.match(b.text)))
        return s.script == "arabic" and s.color != arabic_color and s.size >= arabic_size

    likely = [b for b in texts if looks_like_title(b, styles[id(b)])]
    per_size = Counter(styles[id(b)].size for b in likely)
    per_color = Counter(styles[id(b)].color for b in likely if styles[id(b)].color != arabic_color)
    titles = {id(b) for b in likely
              if per_size[styles[id(b)].size] > 1 or per_color[styles[id(b)].color] > 1
              or _BULLET.match(b.text) or _NUMBER.match(b.text)}
    # "فصل 1" set small right above "خوارج کی معرفت" announces that title; it is not one itself
    for b, following in pairwise(texts):
        if (id(b) in titles and id(following) in titles and b.page_start == following.page_start
                and styles[id(following)].size > LARGER * styles[id(b)].size
                and not _NUMBER.match(b.text) and not _BULLET.match(b.text)):
            titles.discard(id(b))

    tagged = [b for b in blocks if b.kind == "heading"]
    ordinary = Counter((styles[id(b)].font, styles[id(b)].size) for b in texts
                       if b.kind != "heading" and id(b) not in titles)
    as_heading = Counter((styles[id(b)].font, styles[id(b)].size) for b in tagged if id(b) in styles)
    demoted = 0
    for b in tagged:
        s = styles.get(id(b))
        if id(b) in titles or s is None:
            continue
        quoted = s.script == "arabic" and (s.size, s.color) == (arabic_size, arabic_color)
        if ordinary[(s.font, s.size)] > as_heading[(s.font, s.size)] or titles and (quoted or b.page_start in covers):
            b.kind, b.level = "paragraph", None
            demoted += 1
    promoted = 0
    for b in texts:
        if id(b) in titles and b.kind != "heading":
            b.kind = "heading"
            promoted += 1
    if titles:  # else the tags' own levels stand
        _rank([b for b in blocks if b.kind == "heading" and id(b) in styles], styles)
    return {"promoted": promoted, "demoted": demoted}


def _cover_pages(blocks: list[Block]) -> set[int]:
    first = {b.text for b in blocks if b.page_start == 1 and len(b.text) >= 8}
    return {1} | {b.page_start for b in blocks if b.text in first}


def _rank(headings: list[Block], styles: dict[int, Style]) -> None:
    """Levels 1, 2, ... by size. Titles of one colour and nearly one size are one rank, unless
    only some of them are printed on a band."""
    by_look: dict[tuple[int, bool, bool], list[Block]] = defaultdict(list)
    for b in headings:
        s = styles[id(b)]
        by_look[(s.color, bool(_BULLET.match(b.text)), s.band)].append(b)
    ranks: list[tuple[float, bool, list[Block]]] = []
    for (_, bulleted, band), group in by_look.items():
        close = SAME_BAND if band else SAME_RANK
        group.sort(key=lambda b: -styles[id(b)].size)
        while group:
            top = styles[id(group[0])].size
            same = [b for b in group if styles[id(b)].size * close >= top]
            group = group[len(same):]
            size = median(styles[id(b)].size for b in same)
            ranks.append((size / SAME_RANK if bulleted else size * SAME_RANK if band else size, bulleted, same))
    ranks.sort(key=lambda r: -r[0])
    level, last = 0, (0.0, False)
    for size, bulleted, group in ranks:
        if not level or bulleted != last[1] or size * 1.05 < last[0]:
            level, last = level + 1, (size, bulleted)
        for b in group:
            b.level = min(level, 6)


def section_title(block: Block) -> str:
    """The heading as a table of contents shows it: no bullet, no footnote markers."""
    text = block.text
    for a in sorted(block.annotations, key=lambda a: -a.start):
        if a.kind == "footnote_ref":
            start, end = a.start, a.end
            if text[start - 1:start] in ("(", "[") and text[end:end + 1] in (")", "]"):
                start, end = start - 1, end + 1
            text = text[:start] + text[end:]
    return _BULLET.sub("", " ".join(text.split()))
