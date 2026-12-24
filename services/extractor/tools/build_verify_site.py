#!/usr/bin/env python3
"""Build a static HTML site for manual verification of what is stored in the DB.

For every *current* document, every page of the original PDF is shown next to what the
database holds for that page: blocks in reading order (headings, paragraphs, list items,
table cells, footnotes), each with its stored boxes overlaid on the page image.
Regions of the page image that no block covers are the places extraction missed.

Reads Postgres through `docker exec ... psql` (stdlib only; the host has no pip) and renders
page images with poppler's pdftoppm.

    python3 services/extractor/tools/build_verify_site.py            # -> out/verify/index.html
    python3 services/extractor/tools/build_verify_site.py --dpi 60 --skip-images
"""
from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import subprocess
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "data"
OUT = ROOT / "out" / "verify"


def psql_json(container: str, sql: str):
    """Run a query that returns one JSON value and parse it."""
    r = subprocess.run(
        ["docker", "exec", container, "psql", "-U", "almaktab", "-d", "almaktab", "-At", "-c", sql],
        capture_output=True, text=True, check=True,
    )
    return json.loads(r.stdout.strip() or "null")


def page_sizes(pdf: Path, n: int) -> dict[int, tuple[float, float]]:
    """Displayed (rotation-applied) page size in points, from pdfinfo."""
    out = subprocess.run(["pdfinfo", "-f", "1", "-l", str(n), str(pdf)], capture_output=True, text=True).stdout
    sizes = {}
    for m in re.finditer(r"Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+) pts", out):
        sizes[int(m.group(1))] = (float(m.group(2)), float(m.group(3)))
    return sizes


def render_images(pdf: Path, n: int, dest: Path, dpi: int) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    if len(list(dest.glob("*.jpg"))) >= n:
        return
    # pdftoppm names files p-<zero padded>.jpg; split page ranges across processes.
    step = max(1, (n + 5) // 6)
    cmds = []
    for a in range(1, n + 1, step):
        b = min(n, a + step - 1)
        cmds.append(["pdftoppm", "-jpeg", "-jpegopt", "quality=70", "-r", str(dpi), "-f", str(a), "-l", str(b),
                     str(pdf), str(dest / "p")])
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda c: subprocess.run(c, check=True), cmds))
    width = len(str(n))
    for f in dest.glob("p-*.jpg"):  # normalise to <page>.jpg
        num = int(f.stem.split("-")[1])
        f.rename(dest / f"{num}.jpg")


KIND_LABEL = {"paragraph": "P", "heading": "H", "footnote": "FN", "list_item": "LI", "table_cell": "TD"}


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def block_html(b: dict, pg: int) -> str:
    tw, vw = b["total_words"], b["verified_words"]
    ratio = (vw / tw) if tw else 1.0
    q = "ok" if ratio >= 0.999 else ("warn" if ratio >= 0.9 else "bad")
    kind = b["kind"]
    label = f'<span class="lbl">{esc(b["label"])}</span>' if b.get("label") else ""
    h = f' data-h="{b["level"]}"' if b.get("level") else ""
    cont = ""
    if b["page_start"] != b["page_end"]:
        cont = f' <i class="cont">p{b["page_start"]}→{b["page_end"]}</i>'
    tp = b.get("table_pos")
    tpos = f' <i class="cont">cell r{tp["row"]}c{tp["col"]} · table {esc(str(tp["table"]))}</i>' if tp else ""
    return (
        f'<div class="blk k-{kind} q-{q}" id="b{b["ordinal"]}" data-ord="{b["ordinal"]}" data-page="{pg}"{h} '
        f'dir="{b["direction"]}" lang="{esc(b["lang"])}">'
        f'<div class="meta"><b>#{b["ordinal"]}</b> {KIND_LABEL.get(kind, kind)}'
        f'{" L" + str(b["level"]) if b.get("level") else ""} · {b["lang"]} · {vw}/{tw} verified{cont}{tpos}</div>'
        f'{label}<div class="txt">{esc(b["text"])}</div></div>'
    )


def build_doc(doc: dict, blocks: list[dict], dpi: int, skip_images: bool) -> dict:
    pdf = DATA / doc["external_id"]
    n = doc["page_count"]
    slug = f'book{doc["source_file_id"]}'  # stable: a re-extraction replaces the page and reuses its images
    sizes = page_sizes(pdf, n)
    if not skip_images:
        render_images(pdf, n, OUT / "img" / slug, dpi)

    stats = doc["stats"]
    lost = {p["page"]: p for p in stats.get("pages_lost", [])}
    partial = {p["page"]: p for p in stats.get("pages_partial", [])}
    imgonly = set(stats.get("pages_image_only", []))
    notext = set(stats.get("pages_without_text", []))
    unread = {p["page"]: p for p in stats.get("pages_unread_ink", [])}
    pictures = {p["page"]: p for p in stats.get("pages_with_pictures", [])}

    by_page: dict[int, list[dict]] = defaultdict(list)
    box_by_page: dict[int, list[tuple[dict, dict]]] = defaultdict(list)
    for b in blocks:
        by_page[b["page_start"]].append(b)
        for bx in b["boxes"]:
            box_by_page[bx["page"]].append((b, bx))

    pages_html = []
    page_flags: dict[int, list[str]] = {}
    for pg in range(1, n + 1):
        w, h = sizes.get(pg, (595.0, 842.0))
        flags = []
        if pg in lost:
            flags.append("lost")
        if pg in partial:
            flags.append("partial")
        if pg in imgonly:
            flags.append("image-only")
        if pg in notext:
            flags.append("no-text")
        if pg in unread:
            flags.append("unread-ink")
        if pg in pictures:
            flags.append("title-picture" if pictures[pg]["may_be_titles"] else "picture")
        bl = by_page.get(pg, [])
        if not bl and not flags:
            flags.append("empty")
        bad = [b for b in bl if b["total_words"] and b["verified_words"] / b["total_words"] < 0.9]
        if bad:
            flags.append("low-verified")
        if any(b["total_words"] and b["verified_words"] < b["total_words"] for b in bl) and not bad:
            flags.append("some-unverified")
        page_flags[pg] = flags

        overlays = "".join(
            f'<a class="ov k-{b["kind"]}" href="#b{b["ordinal"]}" data-ord="{b["ordinal"]}" '
            f'title="#{b["ordinal"]} {b["kind"]}" style="left:{bx["x0"]/w*100:.3f}%;top:{bx["y0"]/h*100:.3f}%;'
            f'width:{(bx["x1"]-bx["x0"])/w*100:.3f}%;height:{(bx["y1"]-bx["y0"])/h*100:.3f}%"></a>'
            for b, bx in box_by_page.get(pg, [])
        )
        # Footnotes are shown below the body, as on the page.
        body = "".join(block_html(b, pg) for b in bl if b["kind"] != "footnote")
        notes = "".join(block_html(b, pg) for b in bl if b["kind"] == "footnote")
        info = ""
        if pg in lost:
            p = lost[pg]
            info = f'<div class="note">Page lost: {json.dumps({k: v for k, v in p.items() if k != "page"})}</div>'
        elif pg in partial:
            p = partial[pg]
            info = f'<div class="note">Partial: {json.dumps({k: v for k, v in p.items() if k != "page"})}</div>'
        if pg in imgonly:
            info += '<div class="note">Page is image-only (no text layer).</div>'
        flag_html = "".join(f'<span class="flag f-{f}">{f}</span>' for f in flags)
        pages_html.append(
            f'<section class="page" id="p{pg}" data-flags="{" ".join(flags)}">'
            f'<header><b>Page {pg}</b> <span class="lab">label “{esc(doc["page_labels"][pg-1] if pg-1 < len(doc["page_labels"]) else "")}”</span>'
            f' · {len(bl)} blocks {flag_html}</header>'
            f'<div class="cols"><div class="orig"><div class="imgbox" style="aspect-ratio:{w}/{h}">'
            f'<img loading="lazy" src="img/{slug}/{pg}.jpg" alt="page {pg}">'
            f'<div class="ovs">{overlays}</div></div></div>'
            f'<div class="ext">{info}<div class="body">{body or "<p class=empty>— nothing stored for this page —</p>"}</div>'
            f'{"<div class=notes><div class=nh>Footnotes</div>" + notes + "</div>" if notes else ""}</div></div></section>'
        )

    words = stats.get("words", {})
    summary = {
        "id": doc["id"], "slug": slug, "title": doc["title"], "pages": n, "blocks": len(blocks),
        "coverage": stats.get("coverage"), "verified": stats.get("verified_ratio"),
        "needs_review": stats.get("needs_review", []),
        "flagged": sum(1 for f in page_flags.values() if f),
        "rtl": words.get("rtl", {}), "ltr": words.get("ltr", {}),
        "producer": doc.get("producer"), "tagged": doc["tagged"], "version": doc["extractor_version"],
    }
    nav = "".join(
        f'<a href="#p{p}" class="pn {"has-flag" if page_flags[p] else ""} {"hard" if set(page_flags[p]) & {"lost","empty","image-only","no-text","low-verified","partial","unread-ink","title-picture"} else ""}" '
        f'title="{esc(", ".join(page_flags[p]))}">{p}</a>'
        for p in range(1, n + 1)
    )
    toc = "".join(
        f'<a href="#b{b["ordinal"]}" style="padding-inline-start:{(b["level"] or 1) * 18 - 10}px">'
        f'<span><bdi>p{b["page_start"]}</bdi></span> <bdi>{esc(b["text"])}</bdi></a>'
        for b in blocks if b["kind"] == "heading")
    page = render(PAGE_TMPL,
        toc=toc or "<p class=empty>no headings</p>", toc_n=sum(b["kind"] == "heading" for b in blocks),
        title=esc(doc["title"]), nav=nav, pages="\n".join(pages_html),
        review="".join(f"<li>{esc(x)}</li>" for x in summary["needs_review"]) or "<li>none flagged</li>",
        sid=summary["id"], tagged="tagged" if doc["tagged"] else "untagged", producer=esc(doc.get("producer") or "?"),
        cov=pct(summary["coverage"]), ver=pct(summary["verified"]), ver_n=n, blocks=len(blocks),
    )
    (OUT / f"{slug}.html").write_text(page, encoding="utf-8")
    return summary


def render(tmpl: str, **kw) -> str:
    for k, v in kw.items():
        tmpl = tmpl.replace(f"@@{k}@@", str(v))
    return tmpl


def pct(x) -> str:
    return "n/a" if x is None else f"{x*100:.1f}%"


# The books' own typeface (from fonts-incoming/, kept out of git): the text then looks like the
# page beside it. System Nastaliq fonts are heavier and close up the gaps between words.
FONT = "Jameel Noori Nastaleeq.ttf"

CSS = """
@font-face{font-family:"Book Nastaleeq";src:url("fonts/nastaleeq.ttf") format("truetype")}
:root{--bg:#f4f1ea;--card:#fff;--ink:#1d1b16;--mut:#6f6a5e;--line:#ddd6c6;--ok:#2e7d32;--warn:#b26a00;--bad:#c62828;--acc:#1f5f8b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 system-ui,sans-serif}
a{color:var(--acc)}
.top{position:sticky;top:0;z-index:20;background:#fffdf7;border-bottom:1px solid var(--line);padding:8px 16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap}
.top h1{font-size:16px;margin:0}.top .sp{flex:1}
.top label{font-size:13px;color:var(--mut);display:flex;gap:4px;align-items:center}
.stats{padding:10px 16px;color:var(--mut);font-size:13px}
.stats ul{margin:4px 0 0 18px;padding:0;color:var(--bad)}
.nav{padding:6px 16px 10px;display:flex;flex-wrap:wrap;gap:3px}
.pn{min-width:30px;text-align:center;padding:1px 4px;border-radius:4px;background:#e8e3d6;color:var(--ink);text-decoration:none;font-size:12px}
.pn.has-flag{background:#f7e2b8}.pn.hard{background:#f3b9b4}
.toc{margin:0 16px 10px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 12px}
.toc summary{cursor:pointer;font-weight:600}.toc a{display:block;color:var(--ink);text-decoration:none;font:20px/1.9 "Book Nastaleeq","Noto Nastaliq Urdu",serif}
.toc a:hover{background:#fff9e0}.toc a span{font:12px ui-monospace,monospace;color:var(--mut)}
.blk{scroll-margin-top:60px}
.page{background:var(--card);margin:14px 16px;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.page>header{padding:8px 12px;border-bottom:1px solid var(--line);background:#faf7ef;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.lab{color:var(--mut)}
.flag{font-size:11px;padding:1px 6px;border-radius:9px;background:#eee;color:#444}
.f-lost,.f-unread-ink,.f-title-picture,.f-empty,.f-image-only,.f-low-verified,.f-no-text{background:#f7c9c5;color:#7a1410}
.f-partial,.f-some-unverified{background:#fbe4b0;color:#6a4100}
.cols{display:grid;grid-template-columns:minmax(300px,var(--imgw,46%)) 1fr;gap:0;align-items:start}
.orig{position:sticky;top:48px;padding:10px;background:#ece8dc;border-right:1px solid var(--line)}
.imgbox{position:relative;width:100%;background:#fff;box-shadow:0 1px 4px #0003}
.imgbox img{position:absolute;inset:0;width:100%;height:100%;display:block}
.ovs{position:absolute;inset:0;pointer-events:none}
.ov{position:absolute;pointer-events:auto;border:1.5px solid #1f5f8b;background:#1f5f8b14;display:none}
body.show-ov .ov{display:block}
.ov.k-heading{border-color:#8e24aa;background:#8e24aa14}.ov.k-footnote{border-color:#e65100;background:#e6510014}
.ov.k-list_item{border-color:#00838f;background:#00838f14}.ov.k-table_cell{border-color:#558b2f;background:#558b2f14}
.ov.hl,.ov:hover{background:#ffd60066!important;border-width:2.5px}
.ext{padding:10px 14px}
.blk{border:1px solid var(--line);border-inline-start:4px solid var(--acc);border-radius:6px;margin:0 0 8px;padding:6px 10px;background:#fff}
.blk.hl{outline:2px solid #ffb300;background:#fff9e0}
.blk.k-heading{border-inline-start-color:#8e24aa;background:#faf4fc}
.blk.k-heading .txt{font-weight:700}.blk.k-heading[data-h="1"] .txt{font-size:1.35em}.blk.k-heading[data-h="2"] .txt{font-size:1.2em}
.blk.k-footnote{border-inline-start-color:#e65100;background:#fff8f2;font-size:.92em}
.blk.k-list_item{border-inline-start-color:#00838f}.blk.k-table_cell{border-inline-start-color:#558b2f;display:inline-block;min-width:30%}
.blk.q-warn{box-shadow:inset 0 0 0 1px #e0a030}.blk.q-bad{box-shadow:inset 0 0 0 2px #d32f2f;background:#fff3f2}
.meta{font:11px/1.2 ui-monospace,monospace;color:var(--mut);margin-bottom:3px;direction:ltr;text-align:left}
.q-warn .meta{color:var(--warn)}.q-bad .meta{color:var(--bad)}
.lbl{display:inline-block;background:#e65100;color:#fff;border-radius:3px;padding:0 5px;margin-inline-end:6px;font-size:12px}
.txt{font-family:"Book Nastaleeq","Jameel Noori Nastaleeq","Noto Nastaliq Urdu","Noto Naskh Arabic","Amiri","Traditional Arabic",serif;font-size:22px;line-height:2;word-spacing:.12em;white-space:pre-wrap;word-break:break-word}
.blk[dir=ltr] .txt{font-family:Georgia,"Noto Serif",serif;font-size:16px;line-height:1.55}
.blk[lang=ar] .txt{font-family:"Noto Naskh Arabic","Amiri","Traditional Arabic",serif;font-size:19px;line-height:2.2}
.cont{color:#8e24aa;font-style:normal}
.nh{font-weight:600;color:#e65100;margin:10px 0 4px;border-top:1px dashed var(--line);padding-top:6px}
.note{background:#fdecea;color:#7a1410;border:1px solid #f1b0ab;border-radius:6px;padding:6px 10px;margin-bottom:8px;font:12px ui-monospace,monospace}
.empty{color:var(--bad)}
body.only-flagged .page:not([data-flags*=lost]):not([data-flags*=empty]):not([data-flags*=partial]):not([data-flags*=image-only]):not([data-flags*=no-text]):not([data-flags*=low-verified]):not([data-flags*=some-unverified]){display:none}
body.only-bad .page:not([data-flags*=lost]):not([data-flags*=empty]):not([data-flags*=partial]):not([data-flags*=image-only]):not([data-flags*=no-text]):not([data-flags*=low-verified]){display:none}
@media (max-width:900px){.cols{grid-template-columns:1fr}.orig{position:static}}
"""

JS = """
const b=document.body;
const q=(id)=>document.getElementById(id);
q('ov').onchange=e=>b.classList.toggle('show-ov',e.target.checked);
q('flag').onchange=e=>{b.classList.toggle('only-flagged',e.target.checked);if(e.target.checked)q('bad').checked=false,b.classList.remove('only-bad')};
q('bad').onchange=e=>{b.classList.toggle('only-bad',e.target.checked);if(e.target.checked)q('flag').checked=false,b.classList.remove('only-flagged')};
q('w').oninput=e=>document.documentElement.style.setProperty('--imgw',e.target.value+'%');
function hl(o,on){document.querySelectorAll('[data-ord="'+o+'"]').forEach(x=>x.classList.toggle('hl',on))}
document.addEventListener('mouseover',e=>{const t=e.target.closest('[data-ord]');if(t)hl(t.dataset.ord,true)});
document.addEventListener('mouseout',e=>{const t=e.target.closest('[data-ord]');if(t)hl(t.dataset.ord,false)});
document.addEventListener('click',e=>{const a=e.target.closest('a.ov');if(a){e.preventDefault();const t=document.getElementById('b'+a.dataset.ord);if(t)t.scrollIntoView({block:'center'})}});
q('go').onkeydown=e=>{if(e.key==='Enter'){const t=q('p'+e.target.value);if(t)t.scrollIntoView()}};
"""

PAGE_TMPL = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>@@title@@ — verification</title><style>""" + CSS + """</style></head>
<body class="show-ov">
<div class="top"><a href="index.html">← all books</a><h1>@@title@@</h1><span class="sp"></span>
<label><input type="checkbox" id="ov" checked> box overlay</label>
<label><input type="checkbox" id="bad"> only failing pages</label>
<label><input type="checkbox" id="flag"> + partly unverified</label>
<label>image width <input type="range" id="w" min="25" max="70" value="46"></label>
<label>go to page <input id="go" size="4" type="number" min="1" max="@@ver_n@@"></label></div>
<div class="stats"><b>doc #@@sid@@</b> · @@ver_n@@ pages · @@blocks@@ blocks · @@tagged@@ · @@producer@@ · glyph coverage <b>@@cov@@</b> · words verified <b>@@ver@@</b>
<ul>@@review@@</ul>
<div style="margin-top:6px">Page chips: <span class="pn">ok</span> <span class="pn has-flag">some unverified words</span> <span class="pn hard">lost / empty / low verification</span>.
Blue/purple/orange boxes on the image are the regions the DB stored; <b>any text on the image outside a box was not extracted</b>. Hover a block or box to link them.
Red-ringed blocks have &lt;90% verified words, amber 90–99.9%.</div></div>
<details class="toc"><summary>Contents: @@toc_n@@ headings</summary><div dir="rtl">@@toc@@</div></details>
<div class="nav">@@nav@@</div>
@@pages@@
<script>""" + JS + """</script></body></html>"""

INDEX_TMPL = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Al-Maktab — manual verification</title>
<style>""" + CSS + """
table{border-collapse:collapse;margin:16px;background:#fff;width:calc(100% - 32px)}th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}
th{background:#faf7ef}td.n{text-align:right;font-variant-numeric:tabular-nums}.bad{color:var(--bad);font-weight:600}.good{color:var(--ok)}
ul{margin:0;padding-left:16px;font-size:12px;color:var(--bad)}
</style></head><body><div class="top"><h1>Al-Maktab — manual verification</h1></div>
<div class="stats">Left: the original PDF page. Right: what the database stores for that page (reading order, kind, language, verified/total words).
Rows sorted worst first.</div>
<table><tr><th>Book</th><th>Pages</th><th>Blocks</th><th>Glyph coverage</th><th>Words verified</th><th>RTL failed / unverifiable</th><th>Pages flagged</th><th>Needs review</th></tr>
@@rows@@</table></body></html>"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--container", default="almaktab-db-1")
    ap.add_argument("--dpi", type=int, default=70)
    ap.add_argument("--skip-images", action="store_true")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    font = ROOT / "fonts-incoming" / FONT
    if font.exists():
        (OUT / "fonts").mkdir(exist_ok=True)
        shutil.copyfile(font, OUT / "fonts" / "nastaleeq.ttf")

    docs = psql_json(args.container, """
        select json_agg(x order by x.id) from (
          select d.id, d.title, d.page_count, d.producer, d.tagged, d.extractor_version, d.page_labels, d.stats, d.source_file_id,
                 s.external_id
          from documents d join source_files s on s.id = d.source_file_id
          where d.is_current) x""")
    summaries = []
    for doc in docs:
        blocks = psql_json(args.container, f"""
            select coalesce(json_agg(b order by b.ordinal), '[]'::json) from (
              select ordinal, kind, level, label, lang, direction, page_start, page_end, text,
                     boxes, table_pos, verified_words, total_words
              from blocks where document_id = {doc['id']}) b""")
        print(f"doc {doc['id']}: {doc['title']} — {len(blocks)} blocks, {doc['page_count']} pages", flush=True)
        summaries.append(build_doc(doc, blocks, args.dpi, args.skip_images))

    def sort_key(s):
        return (s["verified"] if s["verified"] is not None else 1) * (s["coverage"] or 1)

    rows = []
    for s in sorted(summaries, key=sort_key):
        rtl = s["rtl"]
        cls = "bad" if (s["coverage"] or 1) < 0.99 or (s["verified"] or 1) < 0.9 else "good"
        rows.append(
            f'<tr><td><a href="{s["slug"]}.html">{esc(s["title"])}</a></td><td class="n">{s["pages"]}</td>'
            f'<td class="n">{s["blocks"]}</td><td class="n {cls}">{pct(s["coverage"])}</td>'
            f'<td class="n {cls}">{pct(s["verified"])}</td>'
            f'<td class="n">{rtl.get("failed", 0)} / {rtl.get("unverifiable", 0)}</td>'
            f'<td class="n">{s["flagged"]}</td><td><ul>{"".join("<li>" + esc(x) + "</li>" for x in s["needs_review"])}</ul></td></tr>'
        )
    (OUT / "index.html").write_text(render(INDEX_TMPL, rows="\n".join(rows)), encoding="utf-8")
    print(f"wrote {OUT/'index.html'}")


if __name__ == "__main__":
    main()
