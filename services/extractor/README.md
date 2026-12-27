# Extractor: PDF digitisation and storage service

Turns the library's PDFs (Arabic, Urdu Nastaleeq and Roman Urdu, mostly exported from MS Word)
into structured digital text in PostgreSQL, keeps every paragraph linked to its page in the
original, and serves search across all books with results grouped by book → section → page.

The extraction is fully deterministic: no OCR and no AI or ML. The same PDF bytes always produce
the same document.

```
Google Drive ──sync──▶ source_files ──▶ jobs (queue) ──▶ workers ──▶ documents / sections / blocks
 (or local folder)       md5 change detection   SKIP LOCKED   extract    (PostgreSQL)  ──▶ API / search
```

## Quick start

Run every command from the repository root.

```bash
# 1. Font bank (once, and again when new fonts appear): shaping-capable copies of the PDFs' fonts
docker run --rm -v "$PWD":/repo -w /repo -e PYTHONPATH=services/extractor/src almaktab:dev sh -c '
  almaktab fontbank add --font fonts-incoming/*.ttf --pdf data/*.pdf &&
  almaktab fontbank harvest --pdf data/*.pdf &&
  almaktab fontbank lexicon --words services/extractor/resources/wordlists/urduhack-words.txt'

# 2. Services and ingestion
docker compose up -d --build                           # Postgres :5433, API :8000, workers
docker compose exec worker almaktab ingest-local /data # queue the PDFs in ./data
docker compose exec worker almaktab reextract          # after upgrading the extractor
docker compose exec worker almaktab passages           # after changing only the passage rules
docker compose exec worker almaktab books              # list books; set titles with:
docker compose exec worker almaktab books 9 --title-ur '...' --title-roman '...'
curl 'localhost:8000/search?q=انما الاعمال بالنيات'
```

Google Drive: put a service-account key in `./secrets/drive.json`, share the library folder
with the service account's e-mail, then:

```bash
export ALMAKTAB_DRIVE_CREDENTIALS=/secrets/drive.json ALMAKTAB_DRIVE_FOLDER_ID=<folder id>
docker compose up -d
docker compose exec worker almaktab ingest-drive <folder id>  # or POST /ingest/drive
```

A re-sync only queues files whose Drive `md5Checksum` changed. To extract without a database,
for example while working on the extractor:

```bash
docker compose run --rm worker almaktab extract /data/*.pdf --out /tmp/out   # JSON + readable .txt
```

## API

| Endpoint | Purpose |
|---|---|
| `GET /search?q=&mode=words\|phrase\|fuzzy&kind=&document_id=` | All books, grouped: document → section → hits (page, snippet, highlight offsets) |
| `GET /documents`, `GET /documents/{id}` | Library list; metadata, extraction stats, table of contents |
| `GET /documents/{id}/blocks?section=&start=&limit=` | Digital text in reading order |
| `GET /documents/{id}/pages/{n}` | Everything on page *n* of the original PDF, with boxes |
| `GET /quran/{surah}/{ayah}` | Every place in the library that cites the ayah |
| `POST /ingest/drive`, `GET /jobs` | Trigger a Drive sync; watch the queue |

Search folds diacritics and letter variants (ي/ی/ى, ك/ک, ه/ہ/ة, hamza forms, Arabic-Indic digits)
and ignores apostrophes in Roman Urdu. A query typed without harakat therefore finds vocalised
text, and `aamaal` finds `aa'maal`. Highlights are mapped back onto the original diacritised words.

## How the extraction works (`src/almaktab/extract/`)

Generic PDF tools scramble this material. For example, `اللہ تعالی نے فرمایا` comes out as
`اہلل اعتیل ےن رفامای`, and `إنما الأعمال` comes out as `إمنا األعمال`. The causes, and what this
extractor does about each:

1. **Glyph units, not characters** (`glyphs.py`, `layout.py`). Word draws right-to-left text in
   visual order, one glyph at a time, and a ligature glyph maps to several letters already in
   logical order (`فر`, `للہ`). We group characters into glyphs, reverse *glyphs* per line, then
   restore embedded left-to-right runs (Latin, numbers such as `7/311`).
2. **Structure from the PDF's own tags.** Word exports tagged PDFs (H1, P, Footnote, LI, TD), and
   MuPDF exposes that tree. Each glyph is matched to its element by position, so headings,
   paragraphs, footnotes, lists and table cells come from the author's document, not from
   layout guesses. Text outside the tree (running heads, page numbers) is dropped. Untagged PDFs,
   and macOS exports whose tree does not reach the content, fall back to geometric paragraphs
   plus a repeated-header and page-number filter.
   One thing the tags get wrong is where a list item goes (`order.py`): Word makes bullets that
   share a style one list, so a title on page 6 can be tagged inside page 5's footnote, or titles
   of seven pages in one item. Each item is its own block; one tagged in a footnote but printed
   above body text, or on another page than its list began, goes where it is printed.
   Headings are judged by print, not tags (`headings.py`): a title is short and set in a
   Nastaleeq font larger than the book's Urdu body text (or in coloured Arabic), in a style the
   book repeats. Levels follow size. Tagged headings in body style (89 hadith lines in one book)
   are ordinary text. Books without tags get a section tree the same way. Titles printed on a
   coloured band rank above titles of nearly the same size without one.
   A line set in Nastaleeq is Urdu even when none of its letters is (`عقائد`, `قصص وعبرت`).
3. **The font corrects the PDF's ToUnicode table** (`fonts.py`). Word writes wrong mappings in
   places: harakat or tatweel mapped to a space, `لح` mapped as `لِ`, fatha mapped as `ا`, and
   whole scrambled tables (`ل` → `:`). The embedded font knows each glyph through its cmap, glyph
   names (`uniFCCA`) and GSUB ligature table. We trust the font when it disagrees, but keep the
   author's own character for shared glyphs (ی/ى, 9/٩).
4. **Diacritics by geometry.** Separately drawn marks attach to the letter under them, including
   the right letter inside a ligature. Invisible artefacts are removed: zero-advance spaces
   (`اُ سے`), doubled outline drawing, and justification tatweel.
5. **Verification** (`verify.py`). Every word, Arabic-script and Latin, is re-shaped with
   HarfBuzz and the PDF's own font (or its font-bank copy), then compared with what the PDF
   draws: the same letter glyphs in the same left-to-right order, the same marks on each letter,
   and on a ligature each mark nearest the anchor of the component our text puts it on. Which
   letter a PDF mark belongs to is read from the content stream (Word and macOS draw a mark
   immediately before its letter), not from our layout, so a mark attached to the wrong word is
   reported as a *stray*. A glyph the font identifies as letters is always part of a word,
   whatever text it was given, so a lost ligature cannot hide as a space or a bare mark. Where
   Word and HarfBuzz choose different glyphs (optional ligatures), a word may still verify *by
   spelling*: the letters the glyphs stand for, read from the font, in reading order. Each word
   is `exact`, `spelled`, `failed` or `unverifiable` (no usable shaping font); all four count,
   so the ratio cannot improve by checking fewer words.
5a. **Glyph accounting** (`ledger.py`). Every glyph the PDF draws is filed in exactly one
   bucket: in the text (`emitted`, `space`), not text (`artifact`, `furniture`, `duplicate`,
   `justification`, `invisible`), or *loss* (`rotated`, `undecodable`, `unidentified`,
   `symbol`, `unplaced`). `stats.coverage` is the share of text glyphs not lost;
   `stats.pages_lost` / `pages_partial` / `pages_image_only` name the pages; the buckets must
   add up to the glyphs drawn on every page (`stats.unbalanced_pages` is empty). A document
   whose text or words fall short lists why in `stats.needs_review`.
5b. **Completeness against the page image** (`completeness.py`). The ledger only counts glyphs, so
   it cannot see letters drawn as shapes, titles saved as pictures, or scans. Each page is
   rendered, and every edge of ink must belong to a glyph, a rule or box, or a picture; the rest
   is listed in `stats.pages_unread_ink`, and a page with ink but no text is in `pages_lost`.
   Pictures are listed in `stats.pages_with_pictures` (`may_be_titles`: shaped like a line of
   text) unless they repeat across the book or lie behind text that was read. Text outside the
   structure tree counts as furniture only if it is a page number, repeats, or is a running
   title; otherwise it is `dropped`, a loss. Nothing is recognised: the check says that content
   is there, not what it says.
5c. **Plausibility of the structure** (`structure.py`, `stats.structure`). Flags titles that hold
   too much of the text or have nothing below them, skipped levels, gaps in title and footnote
   numbers, markers and notes without their partner, bulleted lines left as paragraphs, and
   titles that disagree with the PDF's bookmarks or printed contents page. Both checks only
   report; they never change the text or structure.
5d. **Producers other than Word** (`fontbank.py`, `anchors.py`, `paragraphs.py`). PDFs printed through
   PrimoPDF (Ghostscript) are untagged and break habits the rest relies on; each is recognised by
   its effect, never by the producer's name:
   * the embedded width table is cut short, which made fontTools reject every font: it is padded;
   * Urdu glyphs have no ToUnicode: the bank's copy of the font names them. A build that numbers
     its glyphs differently is translated glyph by glyph, by outline;
   * vowels and dots are drawn after the letters: each is put back before the letter whose own
     attachment point (GPOS) it sits on. The nearest box is not good enough: it verifies and is
     wrong (لَْيسَ for لَيْسَ);
   * brackets are mapped to their shape, honorifics to nothing: both are read from the font;
   * every printed line is a block: lines are joined where the next word would not have fitted, so
     clauses the author set on lines of their own stay apart.
6. **Font bank and shaping lexicon** (`fontbank.py`, `lexicon.py`). Word 2019 strips the shaping
   tables from embedded fonts, and a PDF stores one ToUnicode entry per glyph, so a Nastaleeq
   glyph that draws `کی` may be recorded as `ک`. The bank holds a complete copy of each *exact*
   font version. A copy is either a full font file accepted only when every glyph width the PDFs
   kept matches it, or a reconstruction from the corpus's own subsets (shaping tables from a Word
   2010 subset, plus the cmap merged from all subsets). A 105k-word Urdu list, shaped with each
   bank font, maps glyph sequences back to words. A word that fails verification is replaced
   only if exactly one dictionary word draws exactly its glyphs *and* contains the PDF's own
   letters in order. Words are filled in, never swapped.
7. **Glyph identity and diacritic placement for vocalised Arabic** (`fonts.py`, `layout.py`).
   The PDF's ToUnicode text is only the default; the font overrules it with evidence:
   - HarfBuzz *clusters*, shaped with the exact font, show which characters a glyph covers.
     That trims over-claims (`ﷲ` for a glyph that draws `لله` next to its own alef) and fills
     truncations (`تَ` for the `ته` ligature).
   - Glyph names are trusted for diacritics and for the space glyph. Word has mapped sukun as
     `أ`, fatha as `ا`, and the space as `َ`; the glyph outline confirms what is printed.
   - Glyphs the font identifies as letters carry no ToUnicode diacritics. Word maps a ligature
     to one occurrence's text, marks included; every visible mark is its own glyph.
   - Each mark goes to the letter drawn right after it in the content stream (Word and macOS
     both draw mark-then-letter). Inside a ligature, the font's GPOS MarkToLigature anchors
     pick the letter.
   - Fonts are resolved per embedded object (`name#xref`), because macOS embeds a subset per
     page, sometimes from different builds under one name.
   - A build no PDF kept tables for (Traditional Arabic 1,167 glyphs) is matched to a bank
     build with identical outlines at the same glyph ids. Glyphs redrawn between builds are
     marked untrusted and keep their ToUnicode text.
   - Verification compares glyphs exactly, then falls back to comparing what both glyph sets
     *spell* (read from the font), so optional ligatures and combined-mark glyphs that Word
     and HarfBuzz choose differently don't count as errors.
   - **Letters drawn as shape + dots** (`dots.py`). Nastaleeq fonts share one dotless shape
     between ب پ ت ٹ ث (and ح ج چ خ, د ڈ ذ ...) and draw the dots as a separate glyph. Word maps
     the dots to a space and the shape to whichever letter it met first (`قیامب` for `قیامت`,
     `طرخ` for `طرح`). The font's GSUB multiple substitution says which shape + dots make which
     letter; we read it backwards. Stacked inner letters are kept on their word's line.
   - In Nastaleeq fonts Arabic ك ي ى ه become Urdu ک ی ہ, only where the font draws exactly the
     printed glyphs from them. Arabic typefaces are never touched.
   - **Symbol fonts** (`symbols.py`): honorifics drawn as one private-use glyph are spelled out
     (`رحمه الله`, `رضي الله عنه`, `ﷺ`), per font. A new symbol font needs its codes added there.
   - **Fonts nobody can shape** (`outlines.py`). A Word 2019 PDF in a font the bank does not have
     (KFGQPC Uthman Taha Naskh) leaves only ToUnicode, which keeps the first letter of a ligature
     (`كا` → `ك`) and calls shadda + fatha `ذ`. The drawings still tell: a composite glyph made of
     named marks is those marks, and ligatures are looked up by a hash of their outline. In such a
     font a ligature's marks are shared out by drawing order (last letter first) and by which
     letters vocalised Arabic leaves bare. A glyph that only ToUnicode names makes its word
     *unverifiable*: agreeing with ToUnicode proves nothing.
8. **Rule-based semantics** (`citations.py`, `pipeline.py`). Quran passages `﴿…﴾` and
   references `[النحل: 97]` are resolved to surah and ayah. Footnote labels are linked to their
   in-text markers. Display text (NFC, faithful to the author) and search text (folded) are kept
   separately.
9. **Titles saved as pictures** (`pictures.py`). Word draws text with an effect as small pictures. Word 2010
   states their words in the structure tree (`ActualText`), and they are read from there; a picture without
   it (Word 2019) is not read, only reported in `pages_with_pictures`. No OCR.

The current 16 PDFs (1,733 pages) extract in about 37 s with one process per PDF on 12 cores
(the largest, 460 pages, takes 35 s). Extractor 0.5.0, measured honestly (unverifiable words
in the denominator, every glyph accounted for):

- **Arabic script:** 99.5% of 155,388 words verify; **0.35% fail** (538) and 0.17% (264) cannot be
  checked. In 0.4.1 it was 90.6%, with 14,026 words unverifiable, most of them Alvi Nastaleeq.
- **Latin (Roman Urdu):** 99.9% of 65,154 words verify; 2 fail.
- **Coverage:** every book is at 99.2% or above except *00 This is not from the Manhaj…*, whose
  pages 279–460 are rotated and use a legacy Arabic encoding: 139 pages are reported lost
  (coverage 80%) and the book is flagged for review.

Verification 0.3.0 reported 99.4% but missed errors: a word was checked only as a multiset of
glyphs, after splitting at spaces, skipping any glyph whose text had become a space or a bare
mark. Closing those gaps found, and the fixes in 0.4.0 repair, 2,513 spurious spaces drawn
under a neighbouring glyph (inside words: `او ر`, `عَائِشَ ةَ`; before punctuation:
`فرمایا :`), 603 words missing marks their glyphs draw (`تعالی` → `تعالیٰ`, `یقینا` → `یقیناً`),
and 67 words whose letters were lost from a ligature that ToUnicode mapped to a space
(`كَذَّبُواِ يَاتِنَا` → `كَذَّبُوا بِآيَاتِنَا`).

| Bank font | Source | Notes |
|---|---|---|
| Jameel Noori Nastaleeq | archive.org file, matches 9 PDF subsets exactly | "Free of charge for Urdu lovers" |
| Jameel Noori Nastaleeq Kasheeda | archive.org file, matches 17 PDF subsets exactly | same notice |
| Payami Nastaleeq | reconstructed from the PDFs (no public download found) | cmap lacks only ژ |
| Alvi Nastaleeq | reconstructed; the downloadable file is a different version (16,944 vs 16,982 glyphs) | its 49 missing letters come from Jameel Noori, which numbers them identically (`FontBank.borrow_letters` checks this) |
| Traditional Arabic (4 builds) | reconstructed from the PDFs | |

The bank (`var/fontbank/`) and downloaded fonts (`fonts-incoming/`) are kept out of git:
these are third-party fonts, so mount them, don't publish them.

## Data model (`src/almaktab/storage/migrations/`)

This service is the only writer and owns the schema. Other services read.

- `works`: the books. **Use `works.id` in links**: it never changes, while document ids change on
  every re-extraction. `current_document_id` is the text to show. Titles per script are entered by
  hand (NULL = not given). Files with identical bytes share one book; an updated file keeps its book.
- `texts`: one permanent id for each verse, hadith or saying, whichever books print it (`extract/identity.py`). A passage
  finds its text by its wording each time passages are rebuilt. Never delete rows: readers' notes hang on these ids.
- `passages`: what Arabic search runs on (`extract/passages.py`). The books print one hadith as
  several short blocks with the reference on its own line; a passage joins them, with its
  references (`extract/references.py`: work, volume, page, number, grade), pages, and footnotes.
  Arabic footnotes are passages too (`kind = 'footnote'`, `anchor_ordinal` = the passage that
  refers to them). In `tsv`, weight A is the text and D the references. Current text only.
  `refs[].start/end` count Unicode code points; JavaScript strings count UTF-16 units.

- `source_files`: Drive id or local path, md5 and sha256.
- `documents`: one **immutable** extraction per file and extractor version. Re-extracting moves
  `is_current`, so you can upgrade the extractor and re-run with no downtime and no partial
  states.
- `sections`: the heading tree.
- `blocks`: paragraphs, headings, footnotes, list items and table cells, in reading order, with
  `boxes` back into the original pages and `annotations` (footnote links, Quran spans and
  references). The table is hash-partitioned by document and has GIN full-text and trigram
  indexes on the folded text.
- `quran_refs`: surah and ayah index.
- `jobs`: the Postgres queue (SKIP LOCKED, NOTIFY wake-up, retries with backoff, stale-lock
  recovery, at most one active job per file). There is no extra broker to run.

**Scaling:** run more worker containers with `docker compose up -d --scale worker=N`, and more API
replicas behind a load balancer. If the library outgrows Postgres full-text search (millions of
pages, faceting, language analysers), add an OpenSearch index fed from `blocks`; the rest of the
design stays the same.

## Known limitations and next steps

- **538 Arabic-script words fail verification** (0.35%), nearly all vocalised Arabic: marks on the wrong letter (`نِصْفَُ`),
  letters lost from a ligature (`تَْرِي`). They are
  counted per block and per document; repairing them by re-synthesis (try each candidate
  reading of the failing glyphs, keep the one that reproduces the PDF's glyphs) is the next step.
- **Rotated pages and legacy-encoded fonts** are not read yet; the ledger reports them as lost.
- **Roman Urdu titles saved as pictures** (Word text effects) are missing from several books; they
  are reported, not read.
- **What the structure checks cannot see:** numbered lists read as paragraphs, and a title with
  the next line joined to it, unless that breaks the numbering. No book so far has a printed
  contents page, so that comparison is tested on made-up pages only.
- **Words not in the word list** (names, rare words, words typed without a space between them)
  cannot be repaired by the lexicon and stay unverified. Adding words to the list and rebuilding
  the lexicon improves this; verified words from the corpus are a good source.

## Development

```bash
docker compose build
docker run --rm -v "$PWD":/repo -w /repo/services/extractor almaktab:dev python -m pytest -q   # unit tests + golden tests on data/
docker run --rm -v "$PWD":/repo -w /repo/services/extractor almaktab:dev ruff check src tests
```

The compose stack mounts `services/extractor/src`, so code changes take effect after `docker compose restart worker api`.
