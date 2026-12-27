# Library API

Read-only HTTP API over the library: books, their text page by page, the original PDFs, and search in the Arabic text.
Interactive documentation is at `/docs`, its OpenAPI file at `/docs/json`.

| Endpoint | Returns |
|---|---|
| `GET /v1/books?after=&limit=` | The books |
| `GET /v1/books/:id` | One book with its table of contents |
| `GET /v1/books/:id/topics/:section` | One topic with its footnotes; a book's `topics` lists them |
| `GET /v1/books/:id/pages?from=1&limit=10` | Up to 50 pages of text; follow `nextFrom` |
| `GET /v1/books/:id/study` | The whole book as the notes app keeps it: texts under permanent keys, shared between books |
| `GET /v1/books/:id/stream` | The whole book as NDJSON, one page per line |
| `GET /v1/books/:id/file` | The PDF, with byte ranges |
| `GET /v1/search?q=&bookId=&limit=&cursor=` | Arabic passages with book, section, pages, references and footnotes |
| `GET /health/live`, `/health/ready` | Process up; database reachable. Watch `live` only: `ready` keeps a Neon database awake |

## Good to know

- **Ids:** `book.id` is permanent. Block, footnote and section ids belong to one `edition`, which
  changes when the extractor reads the PDF again. If `edition` changes while reading, start afresh.
- **Offsets** (`footnoteRefs`, `quranRefs`, `quranSpans`) are ready for JavaScript's `text.slice()`.
- **`textLost`**: the page's text could not be extracted; show the PDF page instead.
- **Caching:** text is tagged with its edition, so an unchanged page costs one small query (304).
- PDFs stored in Google Drive are not served yet (501, and `hasPdf` is false).

## Search

- Harakat and letter variants never matter. All words must occur, in any order.
- A word also matches with prefixes written onto it (صلاة finds الصلاة, والصلاة, للصلاة); passages with
  the words exactly as typed come first (`exact`). Suffixes and roots are not matched.
- `"…"` or `«…»`: exactly these words in this order. `-word`: without this word.
- A hit is a whole passage or an Arabic footnote (`kind`), from the extractor's `passages` table. Printed
  references come with each hit but are not searched themselves.
- `packages/reading/src/fold.ts` must fold text exactly like the extractor's `to_search`. When one changes, change
  the other and add a case to `packages/contracts/fixtures/search-folding.json`, which tests both.
- At most 5,000 matches are ranked per search (`totalIsMinimum` tells). Measured with 20 searches at
  once on a laptop: 30 ms typically for 2,185 passages, 270 ms for 218,500. Beyond that, a search
  engine can take over inside `modules/search` without changing the contract.

## Run

```bash
npm install
npm run api      # needs the compose database; http://127.0.0.1:4000, restarts on edits
npm test         # also checks every book against the database
npm run check    # types
```

Settings are `ALMAKTAB_API_*` variables: see [`src/config.ts`](src/config.ts). The database user is
`almaktab_reader`, which can only read; `almaktab migrate` sets its password from
`ALMAKTAB_READER_PASSWORD`. Node runs the TypeScript directly, so use only erasable syntax (no enums).

## Layout

`src/modules/<name>/` holds a feature: `routes.ts` (HTTP), `service.ts` (logic), `repository.ts` (SQL),
`mapper.ts` (rows to JSON). The JSON shapes are in `packages/contracts`. The process keeps no state:
run as many copies as needed.
