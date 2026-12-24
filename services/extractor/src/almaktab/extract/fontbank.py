"""Font bank: shaping-capable copies of the exact font versions our PDFs were typeset with.

Word embeds *subsets*. Word 2010/2013 subsets keep the font's GSUB/GPOS tables; Word 2019 strips
them and keeps only a handful of cmap entries, so HarfBuzz cannot shape text with them. Glyph ids
are never renumbered by Word's subsetter, so any complete copy of the *same version* works for
every PDF typeset with that font.

A bank entry is either
  * a full font file we were given or downloaded, accepted only if it is the same version as the
    PDFs (see `compatible`); or
  * a reconstruction harvested from the corpus: the shaping tables of a subset that kept them,
    plus the union of the cmaps of every subset of that font.

Matching is structural, never by name (the same font is called "Jameel Noori Kasheeda" in the
PDFs and "Jameel Noori Nastaleeq Kasheeda" in the file): glyph count, units-per-em, ascent and
descent, and every advance width the subset kept must equal the bank font's.
"""

from __future__ import annotations

import hashlib
import io
import json
import logging
import os
import re
import struct
import tempfile
from bisect import bisect
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

from fontTools.agl import toUnicode
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import cmap_format_12

logging.getLogger("fontTools").setLevel(logging.ERROR)  # embedded subsets have odd timestamps
log = logging.getLogger(__name__)


@dataclass
class Fingerprint:
    num_glyphs: int
    units_per_em: int
    ascent: int
    descent: int

    @classmethod
    def of(cls, tt: TTFont) -> Fingerprint:
        return cls(tt["maxp"].numGlyphs, tt["head"].unitsPerEm, tt["hhea"].ascent, tt["hhea"].descent)


def mend_widths(buf: bytes) -> bytes:
    """An embedded font with its glyph width table (hmtx) padded to the length its header promises.

    Ghostscript-based producers (PrimoPDF) cut the table short after the last glyph used. PDF
    viewers take widths from the PDF and never notice; fontTools rejects the whole font, which
    silently switched off everything the font can tell us. Added widths are 0, which is also how
    Word's subsets mark a glyph they left out."""
    try:
        count = struct.unpack_from(">H", buf, 4)[0]
        tables = {}
        for i in range(count):
            tag, _, offset, length = struct.unpack_from(">4sLLL", buf, 12 + 16 * i)
            tables[tag] = (offset, length, 12 + 16 * i)
        offset, length, record = tables[b"hmtx"]
        full = struct.unpack_from(">H", buf, tables[b"hhea"][0] + 34)[0]
        glyphs = struct.unpack_from(">H", buf, tables[b"maxp"][0] + 4)[0]
    except (struct.error, KeyError):
        return buf  # not a TrueType file, or one without these tables
    need = 4 * full + 2 * max(glyphs - full, 0)
    if length >= need:
        return buf
    out = bytearray(buf) + b"\0" * (-len(buf) % 4)
    struct.pack_into(">LL", out, record + 8, len(out), need)
    return bytes(out + buf[offset : offset + length].ljust(need, b"\0"))


def embedded_font(doc, xref: int) -> bytes | None:
    """The font file embedded under this xref, readable, or None."""
    buf = doc.extract_font(xref)[3]
    return mend_widths(buf) if buf else None


def advances(tt: TTFont) -> list[int]:
    metrics = tt["hmtx"].metrics
    return [metrics[name][0] if name in metrics else 0 for name in tt.getGlyphOrder()]


def gsub_md5(tt: TTFont) -> str | None:
    return hashlib.md5(tt.reader["GSUB"], usedforsecurity=False).hexdigest() if "GSUB" in tt else None


def outline_hashes(tt: TTFont, only: Iterable[int] | None = None, numbered: bool = False) -> dict[int, str]:
    """glyph id -> hash of its outline, for glyphs that have one (subsets empty the rest), or for
    just the glyph ids in `only`. A composite is hashed by the names of its parts, or with
    `numbered` by their glyph ids: subsetters that drop the names keep the numbers."""
    out: dict[int, str] = {}
    if "glyf" not in tt:
        return out
    glyf = tt["glyf"]
    order = tt.getGlyphOrder()
    for gid in range(len(order)) if only is None else only:
        if gid >= len(order):
            continue
        name = order[gid]
        try:
            g = glyf[name]
            if g.numberOfContours == 0:
                continue
            if g.isComposite():
                part = tt.getGlyphID if numbered else str
                data = repr([(part(c.glyphName), c.x, c.y) for c in g.components])
            else:
                coords, ends, _ = g.getCoordinates(glyf)
                data = repr((list(coords), list(ends)))
        except Exception:  # a damaged glyph is simply not compared
            log.debug("unreadable glyph %s", name, exc_info=True)
            continue
        out[gid] = hashlib.md5(data.encode(), usedforsecurity=False).hexdigest()
    return out


def _drawn_gids(tt: TTFont) -> list[int]:
    """Glyph ids with outline data: a subsetter leaves the others empty."""
    loca = tt["loca"]
    return [g for g in range(tt["maxp"].numGlyphs) if loca[g + 1] > loca[g]]


def compatible(bank_adv: list[int], subset_adv: list[int]) -> bool:
    """Every width the subset kept (non-zero) must be the bank font's width for that glyph."""
    if len(bank_adv) != len(subset_adv):
        return False
    kept = [(b, s) for b, s in zip(bank_adv, subset_adv, strict=True) if s]
    return bool(kept) and all(b == s for b, s in kept)


@dataclass
class Entry:
    file: str  # relative to the bank root
    name: str
    source: str  # "file:<original name>" or "corpus"
    fingerprint: dict
    gsub_md5: str | None
    cmap_size: int


class FontBank:
    INDEX = "index.json"

    def __init__(self, root: str | Path):
        self.root = Path(root)
        self.entries: list[Entry] = []
        self._adv: dict[str, list[int]] = {}
        self._out: dict[str, tuple[TTFont, set[int], dict[int, str]]] = {}
        idx = self.root / self.INDEX
        if idx.exists():
            self.entries = [Entry(**e) for e in json.loads(idx.read_text())]

    # --- lookup ----------------------------------------------------------------------------

    def _advances(self, e: Entry) -> list[int]:
        if e.file not in self._adv:
            self._adv[e.file] = json.loads((self.root / (e.file + ".adv.json")).read_text())
        return self._adv[e.file]

    def match(self, subset: TTFont) -> Entry | None:
        fp = asdict(Fingerprint.of(subset))
        cands = [e for e in self.entries if e.fingerprint == fp]
        if not cands:
            return None  # see match_outlines for builds numbered like a bank font
        sub_adv = advances(subset)
        sub_gsub = gsub_md5(subset)
        for e in cands:
            if sub_gsub and e.gsub_md5 and sub_gsub != e.gsub_md5:
                continue
            if compatible(self._advances(e), sub_adv):
                return e
        return None

    def _outlines(self, e: Entry, gids: Iterable[int]) -> dict[int, str]:
        """Hashes of (at least) these glyphs. Bank fonts have up to 25,000 outlines, a subset a few
        hundred: only what is compared is read."""
        if e.file not in self._out:
            self._out[e.file] = (TTFont(self.path(e), lazy=True), set(), {})
        tt, read, hashes = self._out[e.file]
        if new := set(gids) - read:
            hashes.update(outline_hashes(tt, sorted(new), numbered=True))
            read |= new
        return hashes

    def match_outlines(self, subset: TTFont) -> tuple[Entry | None, set[int]]:
        """A build that extends or revises another (Traditional Arabic 1167 vs 1094) numbers the
        shared glyphs identically. Accept a bank font when at least 30 outlines both fonts carry
        are identical at the same glyph id and at most 2% differ (a small subset with the very same
        measurements needs only one, and no difference, when it cannot name its glyphs itself); the differing glyph ids are
        returned as untrusted (redrawn between builds, so the bank cannot vouch for them)."""
        if "glyf" not in subset:
            return None, set()
        fp = Fingerprint.of(subset)
        drawn = _drawn_gids(subset)
        nameless = not subset.getBestCmap() if "cmap" in subset else True
        sub: dict[int, str] = {}
        read = 0  # how many of `drawn` are hashed in `sub`
        best: tuple[Entry, int, set[int]] | None = None
        for e in self.entries:
            n = e.fingerprint["num_glyphs"]
            if e.fingerprint["units_per_em"] != fp.units_per_em or not 0.8 < n / fp.num_glyphs < 1.25:
                continue
            shared, differ = 0, set()
            for at in range(0, len(drawn), 64):
                part = drawn[at : at + 64]
                if at >= read:
                    sub.update(outline_hashes(subset, part, numbered=True))
                    read = at + len(part)
                bank = self._outlines(e, part)
                both = [g for g in part if g in sub and g in bank]
                shared += len(both)
                differ |= {g for g in both if sub[g] != bank[g]}
                if len(differ) > 0.02 * len(drawn):
                    break  # already too many, whatever the rest is like: most fonts end here
            same = shared - len(differ)
            enough = 1 if nameless and e.fingerprint == asdict(fp) and not differ else 30
            if same >= enough and len(differ) <= 0.02 * shared and (best is None or same > best[1]):
                best = (e, same, differ)
        return (best[0], best[2]) if best else (None, set())

    def match_renumbered(self, subset: TTFont, family: str) -> tuple[Entry | None, dict[int, int]]:
        """A build of a bank font whose glyphs are the same drawings under other numbers:
        (bank font, {glyph id in the subset: glyph id in the bank font}).

        Glyphs are paired by outline. Builds differ by runs of glyphs added or taken out, so a
        glyph whose outline the bank lacks still has a sure number when its nearest paired
        neighbours on both sides are shifted by the same amount."""
        if "glyf" not in subset:
            return None, {}
        drawn = _drawn_gids(subset)
        simple = [g for g in drawn if not subset["glyf"][subset.getGlyphName(g)].isComposite()]
        ours = outline_hashes(subset, simple)
        best: tuple[Entry | None, dict[int, int]] = (None, {})
        for e in self.entries:
            if _family(e.name) != _family(family) or e.fingerprint["units_per_em"] != subset["head"].unitsPerEm:
                continue
            theirs: dict[str, list[int]] = {}
            tt = TTFont(self.path(e), lazy=True)
            for g, h in self._outlines(e, _drawn_gids(tt)).items():
                theirs.setdefault(h, []).append(g)
            pairs = {g: theirs[h][0] for g, h in ours.items() if len(theirs.get(h, ())) == 1}
            if len(pairs) >= max(20, 0.4 * len(ours)) and len(pairs) > len(best[1]):
                best = (e, pairs)
        entry, pairs = best
        if entry is None:
            return None, {}
        known = sorted(pairs)
        full = dict(pairs)
        for g in range(subset["maxp"].numGlyphs):
            if g in pairs:
                continue
            at = bisect(known, g)
            if at == 0 and pairs[known[0]] == known[0]:
                full[g] = g  # numbered alike from the start: the space comes before all drawings
            if 0 < at < len(known):
                low, high = known[at - 1], known[at]
                if pairs[low] - low == pairs[high] - high:
                    full[g] = g + pairs[low] - low
        return entry, full

    def path(self, e: Entry) -> Path:
        return self.root / e.file

    def borrow_letters(self) -> list[tuple[str, str, int]]:
        """Complete the letters a reconstructed font lacks from a sibling in the bank.

        No PDF kept Alvi Nastaleeq's letter cmap, so nothing could be shaped with it. Jameel Noori
        Nastaleeq descends from it and numbers the nominal letters identically. A sibling is
        accepted only on proof: every code point both fonts map (at least 20) goes to the same
        glyph id, and so does every init/medi/fina form of every letter that is borrowed.
        Returns [(file, sibling file, letters added)]."""
        done = []
        loaded = {e.file: TTFont(self.path(e), lazy=True) for e in self.entries}
        info = {f: (_cmap_gids(tt), _joining_forms(tt)) for f, tt in loaded.items()}
        for e in self.entries:
            cmap, forms = info[e.file]
            if e.source != "corpus" or not forms or sum(0x0621 <= c <= 0x06D3 and chr(c).isalpha() for c in cmap) >= 20:
                continue
            best: tuple[str, dict[int, int]] | None = None
            for other in self.entries:
                theirs, their_forms = info[other.file]
                shared = [c for c in cmap if c in theirs and 0x0600 <= c <= 0x06FF]
                if other is e or len(shared) < 20 or any(cmap[c] != theirs[c] for c in shared):
                    continue
                add = {c: g for c, g in theirs.items()
                       if 0x0621 <= c <= 0x06D3 and chr(c).isalpha() and c not in cmap
                       and any(g in m for m in forms.values())
                       and all(m.get(g) == their_forms.get(tag, {}).get(g) for tag, m in forms.items())}
                if add and (best is None or len(add) > len(best[1])):
                    best = (other.file, add)
            if best is None:
                continue
            tt = TTFont(io.BytesIO(self.path(e).read_bytes()))
            order = tt.getGlyphOrder()
            sub = cmap_format_12(12)
            sub.platformID, sub.platEncID, sub.language = 3, 10, 0
            sub.cmap = {**(tt.getBestCmap() or {}), **{c: order[g] for c, g in best[1].items()}}
            tt["cmap"].tables = [sub]
            _atomic_write(self.path(e), _save(tt))
            e.cmap_size = len(sub.cmap)
            done.append((e.file, best[0], len(best[1])))
        if done:
            _atomic_write(self.root / self.INDEX, json.dumps([asdict(e) for e in self.entries], indent=2).encode())
        return done

    # --- building --------------------------------------------------------------------------

    def _store(self, tt: TTFont, name: str, source: str, adv: list[int]) -> Entry:
        self.root.mkdir(parents=True, exist_ok=True)
        fp = Fingerprint.of(tt)
        # builds can share metrics and even GSUB, never their widths: those identify the entry
        tag = hashlib.md5(json.dumps([asdict(fp), gsub_md5(tt), adv]).encode(), usedforsecurity=False).hexdigest()[:6]
        file = f"{_slug(name)}-{fp.num_glyphs}-{tag}.ttf"
        _atomic_write(self.root / file, _save(tt))
        _atomic_write(self.root / (file + ".adv.json"), json.dumps(adv).encode())
        entry = Entry(file, name, source, asdict(fp), gsub_md5(tt), len(tt.getBestCmap() or {}))
        self.entries = [e for e in self.entries if e.file != file] + [entry]
        self._adv[file] = adv
        _atomic_write(self.root / self.INDEX, json.dumps([asdict(e) for e in self.entries], indent=2).encode())
        return entry

    def add_font_file(self, path: Path, against: list[TTFont]) -> tuple[Entry | None, str]:
        """Accept a full font only if it is the same version as at least one corpus subset and
        contradicts none of them."""
        tt = TTFont(path)
        fp = Fingerprint.of(tt)
        adv = advances(tt)
        same_shape = [s for s in against if Fingerprint.of(s) == fp]
        if not same_shape:
            return None, "no PDF subset has this glyph count/metrics: a different font or version"
        ok = [s for s in same_shape if compatible(adv, advances(s))
              and (not gsub_md5(s) or gsub_md5(s) == gsub_md5(tt))]
        if len(ok) != len(same_shape):
            return None, f"widths/GSUB disagree with {len(same_shape) - len(ok)} of {len(same_shape)} subsets"
        name = tt["name"].getDebugName(4) or path.stem
        return self._store(tt, name, f"file:{path.name}", adv), f"matches {len(ok)} subset(s)"

    def harvest(self, subsets: list[tuple[str, TTFont]]) -> list[Entry]:
        """Reconstruct bank fonts from corpus subsets of fonts the bank does not cover yet."""
        # Cluster by *build*, not by name: subsets belong together only if every width both kept
        # agrees and their GSUB tables (where both have one) are identical. Two builds of a font
        # can share a name and metrics while numbering glyphs differently.
        clusters: list[dict] = []
        for name, tt in subsets:
            if self.match(tt) is not None:
                continue
            fp, adv, gs = Fingerprint.of(tt), advances(tt), gsub_md5(tt)
            home = None
            for c in clusters:
                if c["name"] != name or c["fp"] != fp or (gs and c["gsub"] and gs != c["gsub"]):
                    continue
                if all(a == b for a, b in zip(adv, c["adv"], strict=True) if a and b):
                    home = c
                    break
            if home is None:
                home = {"name": name, "fp": fp, "gsub": gs, "adv": [0] * len(adv), "members": []}
                clusters.append(home)
            home["members"].append((name, tt))
            home["gsub"] = home["gsub"] or gs
            home["adv"] = [a or b for a, b in zip(home["adv"], adv, strict=True)]
        groups = {(c["name"], i): c["members"] for i, c in enumerate(clusters)}
        made: list[Entry] = []
        for (name, *_), members in groups.items():
            donors = [tt for _, tt in members if "GSUB" in tt]
            if not donors:
                continue  # no subset of this font kept its shaping tables
            donor = max(donors, key=lambda t: len(t.getBestCmap() or {}))
            cmap: dict[int, str] = {}
            merged_adv = [0] * donor["maxp"].numGlyphs
            order = donor.getGlyphOrder()
            for _, tt in members:
                sub_order = tt.getGlyphOrder()
                for cp, gname in (tt.getBestCmap() or {}).items():
                    if gname in sub_order:
                        cmap.setdefault(cp, order[sub_order.index(gname)])
                for i, gname in enumerate(sub_order):  # glyph names that spell a base character
                    text = "" if gname.startswith((".", "glyph")) else toUnicode(gname)
                    if len(text) == 1 and not 0xFB50 <= ord(text) <= 0xFEFF:
                        cmap.setdefault(ord(text), order[i])
                for i, a in enumerate(advances(tt)):
                    merged_adv[i] = merged_adv[i] or a
            font = TTFont(io.BytesIO(_save(donor)))
            sub = cmap_format_12(12)
            sub.platformID, sub.platEncID, sub.language = 3, 10, 0
            sub.cmap = cmap
            font["cmap"].tables = [sub]
            # letters no subset mapped: recover them from presentation forms via GSUB
            from .fonts import complete_cmap

            sub.cmap = {**cmap, **complete_cmap(font, _reverse_single(font))}
            made.append(self._store(font, name, "corpus", merged_adv))
        return made


def collect_subsets(pdf_paths: list[str | Path]) -> list[tuple[str, TTFont]]:
    """Every embedded TrueType subset in the PDFs, as (normalised family name, font)."""
    import pymupdf

    from .fonts import norm_font_name

    out: list[tuple[str, TTFont]] = []
    seen: set[str] = set()
    for p in pdf_paths:
        doc = pymupdf.open(p)
        xrefs: set[int] = set()
        for pno in range(len(doc)):
            for xref, *_rest in doc.get_page_fonts(pno):
                xrefs.add(xref)
        for xref in sorted(xrefs):
            try:
                name, ext, _, buf = doc.extract_font(xref)
                buf = mend_widths(buf)
            except Exception:
                log.debug("cannot extract font xref %s from %s", xref, p, exc_info=True)
                continue
            if not buf or ext not in ("ttf", "otf"):
                continue
            digest = hashlib.md5(buf, usedforsecurity=False).hexdigest()
            if digest in seen:
                continue
            seen.add(digest)
            try:
                tt = TTFont(io.BytesIO(buf), lazy=True)
                if tt["maxp"].numGlyphs < 16 or "hmtx" not in tt:
                    continue
            except Exception:
                log.debug("unparseable font %s in %s", name, p, exc_info=True)
                continue
            base = doc.xref_get_key(xref, "BaseFont")[1].lstrip("/") or name
            family = norm_font_name(base).removesuffix("italic").removesuffix("bold")
            out.append((family, tt))
    return out


def _reverse_single(tt: TTFont) -> dict[str, str]:
    """GSUB single substitutions, reversed: substituted glyph -> its source glyph."""
    single: dict[str, str] = {}
    if "GSUB" not in tt:
        return single
    for lookup in tt["GSUB"].table.LookupList.Lookup:
        for st in lookup.SubTable:
            if lookup.LookupType == 7:
                st = st.ExtSubTable
            if getattr(st, "LookupType", lookup.LookupType) == 1:
                for src, dst in st.mapping.items():
                    single.setdefault(dst, src)
    return single


def _cmap_gids(tt: TTFont) -> dict[int, int]:
    index = {n: i for i, n in enumerate(tt.getGlyphOrder())}
    return {cp: index[n] for cp, n in (tt.getBestCmap() or {}).items() if n in index}


def _joining_forms(tt: TTFont) -> dict[str, dict[int, int]]:
    """{'init'|'medi'|'fina': {nominal glyph id: joined glyph id}} from GSUB."""
    if "GSUB" not in tt:
        return {}
    index = {n: i for i, n in enumerate(tt.getGlyphOrder())}
    gsub = tt["GSUB"].table
    out: dict[str, dict[int, int]] = {}
    for rec in gsub.FeatureList.FeatureRecord if gsub.FeatureList else ():
        if rec.FeatureTag not in ("init", "medi", "fina"):
            continue
        for li in rec.Feature.LookupListIndex:
            for st in gsub.LookupList.Lookup[li].SubTable:
                st = getattr(st, "ExtSubTable", st)
                if st.LookupType == 1:
                    out.setdefault(rec.FeatureTag, {}).update({index[a]: index[b] for a, b in st.mapping.items()})
    return out


def _family(name: str) -> str:
    """Family name without style: both weights of a family are tried, outlines tell them apart."""
    return re.sub(r"[^a-z]", "", name.lower()).removesuffix("italic").removesuffix("bold")


def _slug(name: str) -> str:
    return "".join(c.lower() if c.isalnum() else "-" for c in name).strip("-")


def _save(tt: TTFont) -> bytes:
    out = io.BytesIO()
    tt.save(out)
    return out.getvalue()


def _atomic_write(path: Path, data: bytes) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, path)
