"""PDF -> Document. Deterministic: same bytes in, same document out."""

from __future__ import annotations

import hashlib
import re
import time
import unicodedata
from collections import Counter, defaultdict
from dataclasses import replace
from pathlib import Path

import pymupdf

from .. import __version__
from .citations import find_quran
from .completeness import check_pages, file_dropped_text
from .fonts import FontRegistry
from .glyphs import Chain, Node, page_glyphs
from .headings import MAX_CHARS, join_wrapped_titles, mark_headings, on_band, section_title, style_of
from .layout import block_direction, build_lines, has_direction, mirror_unmapped, to_logical, visual_units
from .ledger import Ledger
from .model import Annotation, Block, Document, Glyph, PageBox, Section
from .order import misfiled_in_notes, reading_order
from .paragraphs import join_wrapped_lines, split_lines
from .pictures import Tree
from .structure import check_structure, structure_reasons
from .symbols import without_symbols
from .text import detect_lang, is_mark, to_display
from .verify import STATUSES, check_run, mark_owners, repair_word, urdu_letters, verification_runs

HEADING = {"H": 1, "H1": 1, "H2": 2, "H3": 3, "H4": 4, "H5": 5, "H6": 6, "Title": 1}
# Elements whose whole subtree is one block, outermost wins.
CONTAINER = {"Note": "footnote", "LI": "list_item", "TD": "table_cell", "TH": "table_cell",
             "BlockQuote": "quote", "Caption": "caption", "TOCI": "paragraph"}
# Leaf paragraph-like elements, innermost wins.
LEAF = {"P", "H", "H1", "H2", "H3", "H4", "H5", "H6", "Title", "Lbl", "LBody", "Quote", "Div"}

NOTE_LIST = "note_list"  # provisional kind, settled in _collect

_DIGITS = re.compile(r"^[0-9٠-٩۰-۹]+$")


def _block_of(chain: Chain) -> tuple[int, str, Node]:
    """Pick the element that forms the block: returns (depth, kind, node)."""
    items = [d for d, node in enumerate(chain) if node.role == "LI"]
    for depth, node in enumerate(chain):
        if node.role in CONTAINER:
            if node.role == "Note" and items and items[-1] > depth:
                # Perhaps not a footnote at all (see order.py): keep its items apart.
                return items[-1], NOTE_LIST, chain[items[-1]]
            if node.role == "LI":  # each item of a nested list is a block of its own
                return items[-1], "list_item", chain[items[-1]]
            if node.role == "Note" and depth + 1 < len(chain):
                # Word puts every footnote of a page in one Footnote element, one P each.
                return depth + 1, "footnote", chain[depth + 1]
            return depth, CONTAINER[node.role], node
    for depth in range(len(chain) - 1, -1, -1):
        node = chain[depth]
        if node.role in HEADING:
            return depth, "heading", node
        if node.role in LEAF:
            return depth, "paragraph", node
    return len(chain) - 1, "paragraph", chain[-1]


def _list_path(chain: Chain) -> tuple[int, ...] | None:
    """Path of the outermost list an item is in; None for an item tagged inside a footnote."""
    if any(n.role == "Note" for n in chain):
        return None
    depth = next(d for d, n in enumerate(chain) if n.role in ("L", "LI"))
    return tuple(n.index for n in chain[: depth + 1])


def _table_pos(chain: Chain, depth: int) -> dict | None:
    table = row = None
    for d, node in enumerate(chain[: depth + 1]):
        if node.role == "Table":
            table = tuple(n.index for n in chain[: d + 1])
        elif node.role == "TR":
            row = node.index
    if table is None:
        return None
    return {"table": "/".join(map(str, table)), "row": row, "col": chain[depth].index}


_PUA = re.compile("[\ue000-\uf8ff\U000f0000-\U0010ffff]")


def _file(g: Glyph, is_space: bool) -> str:
    """Ledger bucket for a glyph that reached the text."""
    if g.note == "unidentified":
        return "unidentified"
    if is_space:
        return "space"
    if "\ufffd" in g.text:
        return "undecodable"
    if _PUA.search(g.text):
        return "symbol"
    return "emitted"


def _assemble(
    glyphs: list[Glyph], rtl: bool, fonts: FontRegistry
) -> tuple[str, list[Annotation], Counter, Counter]:
    """Logical display text for a block, superscript annotations, verification outcomes
    {(script, status): n, "lexicon": n} and accounting {(page, bucket): n}."""
    pieces: list[tuple[str, bool]] = []
    after_phrase = False
    words: Counter = Counter()
    acct: Counter = Counter()
    by_page: dict[int, list[Glyph]] = defaultdict(list)
    for g in glyphs:
        by_page[g.page].append(g)
    for page in sorted(by_page):
        lines, attached = build_lines(by_page[page], fonts.mark_component, fonts.unshaped)
        filed: set[int] = set()
        for line in lines:
            removed: list[Glyph] = []
            units = visual_units(line, attached, removed)
            for g in removed:
                acct[(page, "invisible")] += 1
                filed.add(id(g))
            mirror_unmapped(units, fonts.shape_char, rtl)
            owners = mark_owners(units, fonts)
            for run, script in verification_runs(units, fonts):
                if script == "rtl":
                    words["urdu_letters"] += urdu_letters(run, owners, fonts)
                check = check_run(run, script, owners, fonts)
                if check.status == "failed" and script == "rtl" and repair_word(run, fonts):
                    words["lexicon"] += 1
                    check = check_run(run, script, owners, fonts)
                words[(script, check.status)] += 1
                if check.status == "failed":
                    words[("reason", check.reason)] += 1
            for u in units:
                if u.glyph is None:
                    continue
                acct[(page, _file(u.glyph, u.is_space))] += 1
                filed.add(id(u.glyph))
                for m in u.mark_glyphs:
                    acct[(page, _file(m, False))] += 1
                    filed.add(id(m))
            if pieces and not pieces[-1][0].endswith(" "):
                pieces.append((" ", False))
            for u in to_logical(units, rtl):
                if u.is_space:
                    after_phrase = False
                    if pieces and not pieces[-1][0].endswith(" "):
                        pieces.append((" ", False))
                    continue
                text = u.text
                prev = pieces[-1][0] if pieces else ""
                while prev and is_mark(prev[-1]):
                    prev = prev[:-1]
                if text.startswith("\ufdf2") and prev.endswith("ا"):
                    # ﷲ already contains its alef: after a separately drawn ا it draws لله
                    text = "لله" + text[1:]
                phrase = u.glyph is not None and u.glyph.note == "symbol" and len(text) > 1
                if pieces and (phrase and pieces[-1][0][-1:].isalnum()
                               or after_phrase and text[:1].isalnum()):
                    pieces.append((" ", False))  # a phrase in one glyph is set tight; words are not
                after_phrase = phrase
                pieces.append((text, u.sup))
        # marks that found no line to sit on
        for g in by_page[page]:
            if id(g) not in filed:
                acct[(page, "unplaced")] += 1

    text_parts: list[str] = []
    annotations: list[Annotation] = []
    pos = 0
    sup_start: int | None = None
    sup_text = ""
    for raw, sup in pieces:
        piece = to_display(raw) if not raw.isspace() else " "
        if sup and piece.strip():
            if sup_start is None:
                sup_start, sup_text = pos, ""
            sup_text += piece
        elif sup_start is not None:
            annotations.append(Annotation("footnote_ref", sup_start, pos, {"label": sup_text}))
            sup_start = None
        text_parts.append(piece)
        pos += len(piece)
    if sup_start is not None:
        annotations.append(Annotation("footnote_ref", sup_start, pos, {"label": sup_text}))
    text = _same_digits("".join(text_parts))
    annotations = _whole_markers(text, annotations)
    lead = len(text) - len(text.lstrip())
    text = text.strip()
    for a in annotations:
        a.start -= lead
        a.end = min(a.end - lead, len(text))
    annotations = [a for a in annotations if a.start >= 0 and a.end > a.start]
    return text, annotations, words, acct


def _same_digits(text: str) -> str:
    """One script of digits within a number: a zero typed in Latin prints as Urdu's in the same font,
    ۱0 for ۱۰. The number's first digit decides. And ۱ typed for the alef of الله, which looks the same."""
    def unify(m: re.Match) -> str:
        zero = ord(m.group()[0]) - unicodedata.digit(m.group()[0])
        return "".join(chr(zero + unicodedata.digit(c)) for c in m.group())

    text = re.sub(r"[0-9٠-٩۰-۹]{2,}", unify, text)
    return re.sub(r"(?<!\w)[1١۱](?=لل[هہ](?!\w))", "ا", text)


def _whole_markers(text: str, refs: list[Annotation]) -> list[Annotation]:
    """One marker where only the brackets of (1) are raised, and not its number."""
    out: list[Annotation] = []
    for a in refs:
        last = out[-1] if out else None
        if (last and last.data["label"].strip() == "(" and a.data["label"].strip() == ")"
                and _DIGITS.match(number := text[last.end : a.start].strip())):
            out[-1] = Annotation("footnote_ref", last.start, a.end, {"label": f"({number})"})
        else:
            out.append(a)
    return out


def _verified(words: Counter) -> tuple[int, int]:
    """(verified, total) word runs of a block, both scripts."""
    total = sum(n for k, n in words.items() if isinstance(k, tuple) and k[0] in ("rtl", "ltr"))
    ok = sum(words[(s, st)] for s in ("rtl", "ltr") for st in ("exact", "spelled"))
    return ok, total


def _word_stats(words: Counter) -> dict:
    out: dict = {}
    for script in ("rtl", "ltr"):
        c = {st: words[(script, st)] for st in STATUSES}
        total = sum(c.values())
        c["total"] = total
        c["verified_ratio"] = round((c["exact"] + c["spelled"]) / total, 4) if total else None
        out[script] = c
    out["failed_reasons"] = {k[1]: n for k, n in sorted(words.items(), key=lambda kv: -kv[1])
                             if isinstance(k, tuple) and k[0] == "reason"}
    out["repaired_by_lexicon"] = words["lexicon"]
    out["urdu_letters_restored"] = words["urdu_letters"]
    return out


def _review(stats: dict) -> list[str]:
    """Reasons a person should look at this extraction before it is trusted. Failed words are
    evidence of wrong text; unverifiable words only lack proof (no usable shaping font)."""
    reasons = []
    if stats["pages_lost"]:
        reasons.append(f"{len(stats['pages_lost'])} page(s) lost most of their text")
    if stats["pages_image_only"]:
        reasons.append(f"{len(stats['pages_image_only'])} page(s) are images only (scanned?)")
    unread = [p for p in stats["pages_unread_ink"] if p["page"] not in {x["page"] for x in stats["pages_lost"]}]
    if unread:
        reasons.append(f"{len(unread)} page(s) show content that is not in the text")
    if dropped := stats["glyphs"].get("dropped"):
        reasons.append(f"{dropped} glyphs outside the page structure were dropped")
    titles = [p for p in stats["pages_with_pictures"] if p["may_be_titles"]]
    if titles:
        reasons.append(f"{len(titles)} page(s) have pictures shaped like a line of text: titles?")
    if len(stats["pages_with_pictures"]) > len(titles):
        reasons.append(f"{len(stats['pages_with_pictures']) - len(titles)} page(s) have other pictures")
    if stats["pages_hidden_text"]:
        reasons.append(f"{len(stats['pages_hidden_text'])} page(s) have invisible text (another program's OCR?)")
    if stats["coverage"] is not None and stats["coverage"] < 0.99:
        reasons.append(f"glyph coverage {stats['coverage']:.2%}")
    for script in ("rtl", "ltr"):
        w = stats["words"][script]
        if w["total"] < 50:
            continue
        if w["failed"] > 0.01 * w["total"]:
            reasons.append(f"{w['failed']} {script} words fail verification ({w['failed'] / w['total']:.1%})")
        if w["unverifiable"] > 0.2 * w["total"]:
            reasons.append(f"{w['unverifiable'] / w['total']:.0%} of {script} words cannot be verified")
    return reasons + structure_reasons(stats["structure"])


def extract_pdf(source: str | Path | bytes, *, title: str | None = None) -> Document:
    started = time.perf_counter()
    data = source if isinstance(source, bytes) else Path(source).read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    doc = pymupdf.open(stream=data, filetype="pdf")
    tagged = bool(doc.pdf_catalog() and doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")[0] != "null")
    fonts = FontRegistry(doc)

    ledger = Ledger()
    grouped, meta, counters = _collect(doc, tagged, fonts, ledger)
    if tagged and counters["glyphs"] and counters["artifact"] > 0.5 * counters["glyphs"]:
        # A structure tree that does not reach the page content (seen in macOS Quartz exports):
        # fall back to geometric paragraphs and filter running heads/page numbers ourselves.
        tagged = False
        ledger = Ledger()
        grouped, meta, counters = _collect(doc, tagged, fonts, ledger)
        counters["structure_unusable"] = 1

    if not tagged:
        split_lines(grouped, meta, fonts)
        for key in join_wrapped_lines(grouped, fonts) | join_wrapped_titles(grouped, fonts):
            del meta[key]
    blocks: list[Block] = []
    styles: dict[int, object] = {}
    words: Counter = Counter()
    block_acct: dict[int, Counter] = {}
    block_words: dict[int, Counter] = {}
    fills: dict[int, list[tuple[float, float, float, float]]] = {}
    list_of = {k: _list_path(m[2]) for k, m in meta.items() if m[0] == "list_item"}
    last: tuple[int, bool] | None = None  # page and direction of the block before
    for key in reading_order(grouped, {k: m[0] for k, m in meta.items()}, list_of):
        glyphs = grouped[key]
        kind, node, chain, depth = meta[key]
        rtl = block_direction(glyphs) == "rtl"
        if has_direction(glyphs):
            last = (glyphs[0].page, rtl)
        elif not tagged and last is not None and last[0] == glyphs[0].page:
            rtl = last[1]  # digits and brackets alone read as the text they follow
        text, ann, w, acct = _assemble(glyphs, rtl, fonts)
        words += w
        for (page, bucket), n in acct.items():
            ledger.add(page, bucket, n)
        if not text:
            continue
        label = None
        if kind == "footnote":
            first = min((g for g in glyphs if g.text.strip()), key=lambda g: g.seq)
            label, text, ann = _split_label(text, ann, first.text.isdigit())
        boxes = _boxes(glyphs)
        verified, total = _verified(w)
        block = Block(
            ordinal=len(blocks), kind=kind, text=text, lang=detect_lang(without_symbols(text)),
            direction="rtl" if rtl else "ltr", boxes=boxes,
            level=HEADING.get(node.role) if kind == "heading" else None,
            label=label, struct_role=node.raw or node.role,
            table=_table_pos(chain, depth) if kind == "table_cell" else None,
            annotations=ann + find_quran(text), verified_words=verified, total_words=total,
        )
        block_acct[id(block)] = acct
        block_words[id(block)] = w
        if (style := style_of(glyphs, fonts)) is not None:
            styles[id(block)] = style
            if style.script == "urdu" and block.lang == "ar":
                block.lang = "ur"  # عقائد, قصص وعبرت: no letter tells, but Nastaleeq is how Urdu is set
            if boxes and len(text) <= MAX_CHARS and style.script != "other":
                page = doc[boxes[0].page - 1]
                if page.number not in fills:
                    fills[page.number] = _filled_rects(page)
                style.band = on_band(boxes[0], fills[page.number], page.rect.width)
        blocks.append(block)

    blocks = _merge_footnote_continuations(blocks)
    if not tagged:
        kept, removed = _drop_running_furniture(blocks, {p.number + 1: p.rect.height for p in doc})
        kept_ids = {id(b) for b in kept}
        for b in blocks:
            if id(b) not in kept_ids and id(b) in block_acct:
                ledger.move(block_acct[id(b)], "furniture")
                words.subtract(block_words.get(id(b), {}))  # a page number is not text to verify
        blocks = kept
        counters["furniture_blocks"] = removed
    for b in blocks:
        for a in b.annotations:
            if a.kind == "footnote_ref":
                a.data["label"] = re.sub(r"[^0-9٠-٩۰-۹]", "", a.data["label"]) or a.data["label"]

    if typed := _promote_typed_footnotes(blocks):
        blocks = _merge_footnote_continuations(blocks)
    _mark_in_titles(blocks)
    _link_footnotes(blocks)
    headings = mark_headings(blocks, styles)

    doc_title = title or (doc.metadata or {}).get("title") or ""
    sections = _sections(blocks, doc_title)
    labels = [p.get_label() or str(p.number + 1) for p in doc]
    if tagged:
        title_letters = {"".join(c for c in b.text if c.isalpha()) for b in blocks if b.kind == "heading"}
        file_dropped_text(ledger, len(doc), title_letters)
    completeness = check_pages(doc, ledger)
    accounting = ledger.summary(len(doc), _image_only_pages(doc, ledger), completeness["pages_unread_ink"])
    bookmarks = [(t, p) for _, t, p in doc.get_toc() if p > 0]
    word_stats = _word_stats(words)
    stats = {
        "pages": len(doc),
        "blocks": len(blocks),
        "footnotes": sum(b.kind == "footnote" for b in blocks),
        "footnotes_typed_by_hand": typed,
        "headings": sum(b.kind == "heading" for b in blocks),
        "headings_from_style": headings["promoted"],
        "heading_tags_ignored": headings["demoted"],
        "glyphs_repaired_from_font": counters["repaired"],
        "letters_recomposed_from_dots": counters["recomposed"],
        **{k: v for k, v in counters.items() if k in ("structure_unusable", "misfiled_in_footnotes", "furniture_blocks", "picture_words")},
        **accounting,
        **completeness,
        "structure": check_structure(blocks, len(doc), bookmarks),
        "words": word_stats,
        "verified_ratio": word_stats["rtl"]["verified_ratio"],
        "unbalanced_pages": ledger.unbalanced(),
        "seconds": round(time.perf_counter() - started, 3),
    }
    stats["needs_review"] = _review(stats)
    return Document(
        sha256=sha, title=doc_title, page_count=len(doc),
        producer=(doc.metadata or {}).get("producer", ""), tagged=tagged,
        blocks=blocks, sections=sections, page_labels=labels, stats=stats, extractor_version=__version__,
    )


def _filled_rects(page: pymupdf.Page) -> list[tuple[float, float, float, float]]:
    """Coloured fills on a page, as rectangles; white ones are not seen."""
    return [tuple(d["rect"]) for d in page.get_drawings()
            if d.get("fill") and min(d["fill"]) < 0.99]


def _image_only_pages(doc: pymupdf.Document, ledger: Ledger) -> list[int]:
    """Pages that draw no text at all but are mostly covered by images: scans, which only OCR
    could read."""
    out = []
    for p in doc:
        if ledger.drawn[p.number + 1]:
            continue
        area = abs(p.rect)
        covered = sum(abs(pymupdf.Rect(i["bbox"]) & p.rect) for i in p.get_image_info())
        if area and covered >= 0.5 * area:
            out.append(p.number + 1)
    return out


def _collect(doc: pymupdf.Document, tagged: bool, fonts: FontRegistry, ledger: Ledger):
    grouped: dict[tuple, list[Glyph]] = defaultdict(list)
    meta: dict[tuple, tuple[str, Node, Chain, int]] = {}
    counters: dict[str, int] = defaultdict(int)
    tree = Tree(doc) if tagged else None
    for page in doc:
        fonts.register_page(page.number)
        pairs, st = page_glyphs(page, tagged, fonts, ledger, tree)
        for k, v in st.items():
            counters[k] += v
        for chain, g in pairs:
            depth, kind, node = _block_of(chain)
            key = tuple(n.index for n in chain[: depth + 1])
            grouped[key].append(g)
            meta.setdefault(key, (kind, node, chain, depth))
    note_lists = {k for k, m in meta.items() if m[0] == NOTE_LIST}
    if note_lists:
        misfiled = misfiled_in_notes(grouped, {k: m[0] for k, m in meta.items()}, note_lists)
        for k in note_lists:
            meta[k] = ("list_item" if k in misfiled else "footnote", *meta[k][1:])
        counters["misfiled_in_footnotes"] = len(misfiled)
    return grouped, meta, counters


def _drop_running_furniture(blocks: list[Block], page_heights: dict[int, float]) -> tuple[list[Block], int]:
    """Untagged documents: remove running heads/feet and page numbers, deterministically.

    A block is furniture if it sits in the top or bottom 12% of its page and either is only a
    number, or its text (digits masked) repeats in that band on at least 3 pages / 20% of pages,
    with nothing of the book printed further out.
    """
    def band(b: Block) -> bool:
        box = b.boxes[0]
        h = page_heights.get(box.page) or 1
        return len(b.boxes) == 1 and (box.y1 <= 0.12 * h or box.y0 >= 0.88 * h)

    masked = lambda t: re.sub(r"[0-9٠-٩۰-۹]+", "#", t)
    counts: dict[str, set[int]] = defaultdict(set)
    for b in blocks:
        if band(b):
            counts[masked(b.text)].add(b.page_start)
    pages = len(page_heights) or 1

    def repeated(b: Block) -> bool:
        if b.text.rstrip().endswith(":"):
            return False  # "قال تعالى:" opens many a page, but it introduces what follows
        return bool(re.fullmatch(r"[^\w\[\]]*[0-9٠-٩۰-۹]*[^\w\[\]]*", b.text)) or len(counts[masked(b.text)]) >= max(3, 0.2 * pages)

    # Furniture is the outermost thing on its page: go inwards from each edge and stop at the
    # first text that is not. A line that merely repeats under a title is the book's own.
    drop: set[int] = set()
    by_page: dict[int, list[Block]] = defaultdict(list)
    for b in blocks:
        if b.boxes:
            by_page[b.page_start].append(b)
    for page, found in by_page.items():
        half = (page_heights.get(page) or 1) / 2
        for top in (True, False):
            side = [b for b in found if (b.boxes[0].y1 <= half) == top]
            stop = None
            for b in sorted(side, key=lambda b: b.boxes[0].y0 if top else -b.boxes[0].y1):
                mid = (b.boxes[0].y0 + b.boxes[0].y1) / 2
                if band(b) and repeated(b):
                    if stop is None or abs(mid - stop) < 6:  # beside it: a page number and its line
                        drop.add(id(b))
                elif stop is None:
                    stop = mid
    out = []
    for b in blocks:
        if id(b) in drop:
            continue
        b.ordinal = len(out)
        out.append(b)
    return out, len(blocks) - len(out)


def _split_label(text: str, ann: list[Annotation], number_first: bool = False) -> tuple[str | None, str, list[Annotation]]:
    """A footnote starts with its number (usually superscript): move it to `label`. `number_first`:
    a number was drawn first, wherever the line's direction puts it."""
    cut = 0
    label = None
    if ann and ann[0].kind == "footnote_ref" and ann[0].start == 0:
        first = ann.pop(0)
        label, cut = first.data["label"].strip(), first.end
    elif ann and ann[-1].kind == "footnote_ref" and ann[-1].end == len(text) and _DIGITS.match(ann[-1].data["label"].strip()):
        # a note in Latin letters set right to left: its number is drawn first, and reads last
        last = ann.pop()
        return last.data["label"].strip(), text[: last.start].rstrip(), ann
    else:
        m = re.match(r"^[(\[]?([0-9٠-٩۰-۹]{1,4})[)\]]?", text)
        if not m and (last := re.search(r"(?<=[^\W\d_]) ([0-9]{1,2})$", text)) and number_first:
            return last.group(1), text[: last.start()], ann
        if m:
            label, cut = m.group(1), m.end()
    if label is None:
        return None, text, ann
    label = re.sub(r"[^0-9٠-٩۰-۹]", "", label) or label
    rest = text[cut:]
    shift = cut + (len(rest) - len(rest.lstrip()))
    for a in ann:
        a.start -= shift
        a.end -= shift
    return label, rest.strip(), [a for a in ann if a.start >= 0]


def _promote_typed_footnotes(blocks: list[Block]) -> int:
    """Notes typed by hand as ordinary paragraphs ("1 text" at the foot of the page) become
    footnotes. The proof is the marker: the paragraph starts with a number that an earlier block
    on that page carries as a raised marker inside its text. Whatever is printed below such a note
    on the page is notes too: a further number starts the next one, other paragraphs continue it
    (left without a label, for `_merge_footnote_continuations`)."""
    inline: dict[int, set[str]] = defaultdict(set)  # page -> labels marked in running text so far
    note: Block | None = None  # the last hand-typed note
    promoted = 0
    tagged = {(b.page_start, _plain_number(b.label)) for b in blocks if b.kind == "footnote" and b.label}
    for b in blocks:
        if b.kind == "footnote":
            continue
        below = (note is not None and b.page_start == b.page_end == note.page_start
                 and b.boxes[0].y0 > note.boxes[0].y0)
        if b.kind == "paragraph" and b.boxes:
            label, text, ann = _split_label(b.text, [replace(a) for a in b.annotations])
            raised = bool(b.annotations) and b.annotations[0].kind == "footnote_ref" and b.annotations[0].start == 0
            typed = raised or re.match(r"[0-9٠-٩۰-۹]{1,2}(?:\s|[^\W\d_])", b.text)
            if typed and text and label and (
                    _plain_number(label) in inline[b.page_start] and (b.page_start, _plain_number(label)) not in tagged
                    or below and raised):
                b.kind, b.label, b.text, b.annotations = "footnote", label, text, ann
                note = b
                promoted += 1
                continue
            if below:
                b.kind = "footnote"
                continue
        for a in b.annotations:
            if a.kind == "footnote_ref" and a.start > 0:
                inline[b.page_end].add(_plain_number(a.data["label"]))  # printed (١), its note 1
    return promoted


def _mark_in_titles(blocks: list[Block]) -> None:
    """A footnote marker set as plain text in a title, مسارعت (۱) ومبادرت: known by a note of that
    number on the page that no other marker there names."""
    named = {(b.page_end, _plain_number(a.data["label"])) for b in blocks if b.kind != "footnote"
             for a in b.annotations if a.kind == "footnote_ref"}
    notes = {(b.page_start, _plain_number(b.label)) for b in blocks if b.kind == "footnote" and b.label}
    for b in blocks:
        if b.kind not in ("heading", "list_item"):
            continue
        for m in re.finditer(r"(?<=\()[0-9٠-٩۰-۹]{1,2}(?=\))", b.text):
            key = (b.page_end, _plain_number(m.group()))
            if key in notes - named:
                b.annotations.append(Annotation("footnote_ref", m.start(), m.end(), {"label": m.group()}))
                named.add(key)


def _plain_number(label: str) -> str:
    """۱ and ١ as 1: a marker in Urdu digits can have its note in others."""
    return "".join(str(unicodedata.digit(c, c)) for c in label)


def _link_footnotes(blocks: list[Block]) -> None:
    """Point each in-text marker at its footnote: same label, on the marker's page or the next
    (Word footnotes can spill over), nearest first. Word files all notes of a page after the
    page's first marker, so a later marker's note can come before it, on the same page."""
    by_label: dict[str, list[Block]] = defaultdict(list)
    for b in blocks:
        if b.kind == "footnote" and b.label:
            by_label[_plain_number(b.label)].append(b)
    for b in blocks:
        if b.kind == "footnote":
            continue
        for a in b.annotations:
            if a.kind != "footnote_ref":
                continue
            cands = [f for f in by_label.get(_plain_number(a.data.get("label", "")), [])
                     if (f.ordinal > b.ordinal and b.page_end <= f.page_start <= b.page_end + 1)
                     or (f.ordinal < b.ordinal and f.page_start == b.page_end)]
            if cands:
                # same page before next page; then notes after the marker before earlier ones
                a.data["block"] = min(cands, key=lambda f: (
                    f.page_start != b.page_end, f.ordinal < b.ordinal, abs(f.ordinal - b.ordinal))).ordinal
    _notes_overleaf(blocks)


def _notes_overleaf(blocks: list[Block]) -> None:
    """Where the numbers start over at the foot of a page, (1) (2) ... (1), the last marker's note
    is note 1 of the next page: Word broke the page after placing it. Known by that note having no
    marker of its own, while the note on this page has another."""
    markers: dict[int, list[tuple[Block, Annotation]]] = defaultdict(list)
    for b in blocks:
        for a in b.annotations:
            if b.kind != "footnote" and a.kind == "footnote_ref" and "block" in a.data:
                markers[a.data["block"]].append((b, a))
    for ordinal, shared in markers.items():
        page = blocks[ordinal].page_start
        if any(b.page_end == page for b, _ in shared):
            # the note has its marker: one on the page before was printed without a note
            for _, a in (m for m in shared if m[0].page_end < page):
                del a.data["block"]
            shared[:] = [m for m in shared if m[0].page_end >= page]
    for note in blocks:
        if note.kind != "footnote" or not note.label or note.ordinal in markers:
            continue
        number = _plain_number(note.label)
        for shared in list(markers.values()):
            b, a = shared[-1]
            if (len(shared) > 1 and b.page_end == note.page_start - 1 == blocks[a.data["block"]].page_start
                    and shared[0][0] is not b and _plain_number(a.data["label"]) == number):
                shared.pop()
                a.data["block"] = note.ordinal
                markers[note.ordinal] = [(b, a)]
                break


def _merge_footnote_continuations(blocks: list[Block]) -> list[Block]:
    out: list[Block] = []
    for b in blocks:
        prev = out[-1] if out else None
        if b.kind == "footnote" and b.label is None and prev is not None and prev.kind == "footnote":
            shift = len(prev.text) + 1
            prev.text = f"{prev.text} {b.text}"
            prev.boxes.extend(x for x in b.boxes)
            prev.annotations.extend(
                type(a)(a.kind, a.start + shift, a.end + shift, a.data) for a in b.annotations)
            prev.verified_words += b.verified_words
            prev.total_words += b.total_words
            continue
        b.ordinal = len(out)
        out.append(b)
    return out


def _boxes(glyphs: list[Glyph]) -> list[PageBox]:
    acc: dict[int, list[float]] = {}
    for g in glyphs:
        b = acc.get(g.page)
        if b is None:
            acc[g.page] = [g.x0, g.y0, g.x1, g.y1]
        else:
            b[0], b[1], b[2], b[3] = min(b[0], g.x0), min(b[1], g.y0), max(b[2], g.x1), max(b[3], g.y1)
    return [PageBox(p, *(round(v, 2) for v in acc[p])) for p in sorted(acc)]


def _sections(blocks: list[Block], title: str) -> list[Section]:
    root = Section(0, 0, title, None, None, 0)
    sections = [root]
    stack = [root]
    for b in blocks:
        if b.kind == "heading":
            level = b.level or 1
            while len(stack) > 1 and stack[-1].level >= level:
                stack.pop().last_block = b.ordinal - 1
            s = Section(len(sections), level, section_title(b), b.ordinal, stack[-1].ordinal, b.ordinal)
            sections.append(s)
            stack.append(s)
        b.section = stack[-1].ordinal
    last = blocks[-1].ordinal if blocks else 0
    for s in stack:
        s.last_block = last
    return sections
