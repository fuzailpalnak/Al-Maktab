# Web app

The library for readers: search, books, and reading. React, TypeScript and Vite; it only reads the
[library API](../api/README.md).

```bash
npm install
npm run web                      # http://localhost:5173, needs the API on :4000
npm test -w @almaktab/web        # text handling
npm run check                    # types
docker compose up -d --build web # as deployed: http://localhost:3000
```

| Address | Screen |
|---|---|
| `/` | Search, and the book being read |
| `/search?q=&book=` | Passages; `book` limits them to one book |
| `/books`, `/books/:id` | All books; one book's contents |
| `/books/:id/topics/:topic/:part` | Reading one topic, or a part of a long one; `#b12` leads to a block |
| `/books/:id/:page` | A page by its number: leads to the topic read there |

## Design rules

Classical print: ink on paper, square corners, visible rules. The tokens are at the top of `src/styles.css`.

- **One spine.** A single hairline runs down every screen. Text stands left of it; what belongs beside the text,
  such as page numbers, particulars and footnotes, right of it. Browsing is 1120px wide, split 70/30; the reader
  1280px: rail, text, footnotes. Below 1024px there is one column, with the spine at its right edge.
- **The scripts come first.** Never `letter-spacing`, justified text, drop caps or clipped overflow on Arabic or
  Urdu. Line height: Urdu 2.25–2.45, Arabic 2.0–2.15. Mark such text with `lang`; the styles hang on it.
- **Rubric red** means only: read this far, this row, this footnote, this link. Everything else is ink and paper,
  but for the headings of a topic.
- **Headings go by level**, never by which one is being read: the title large in ink over a hairline,
  then bold in lapis, then bold in ochre. The same heading looks the same on every page of every book.
- **One topic to a page.** A long one is divided into parts, between passages. Printed page
  numbers do not interrupt the text; the top of a topic names its pages, for quoting.
- **Arabic first.** Urdu and Roman are switched on in the rail, either or both. A translation is smaller, grey,
  named, and ruled on the side it is read from. A passage printed without Arabic always shows.
- **Footnotes** are open, beside their paragraph; in one column under it, in a drawer that can be closed. Pointing
  at a marker lights its note and the spine between them, and the other way round.
- **Verses** are indented and ruled; the line that introduces a quotation stands close to it; references are small.
- **Every Arabic word is a way in.** Clicking it says how often it stands in all books, and leads to the search.
- Faces: Amiri and Noto Nastaliq Urdu (bundled); Playfair Display, Lora, Inter and JetBrains Mono for Latin
  (Google Fonts). Icons: Lucide. No shadows, no rounded corners. Motion only explains a change.

## Good to know

- The website is called مكتبة أبي زيد. The name stands in `src/components/frame.tsx`, `index.html` and `public/manifest.webmanifest`.
- Every wait is shown: `Loading` for a screen or list, `Spinner` inside a button or line (`src/components/messages.tsx`).
  Before the app itself has loaded, `index.html` shows the name with a spinner. A failure takes the spinner's place and offers to try again.
- What stands before the first topic of a book (topic 0) has no heading, and is not given one.
- The app calls `/v1` on its own address. Vite (`ALMAKTAB_WEB_API`) and nginx pass it on to the API.
- The place in each book and the display settings stay in the browser (`localStorage`); there are no accounts.
- The API says which sections are topics (`topics` of a book). A chapter that is only a title opens with its
  first topic. Where the text of a page could not be read, a line says so. The printed pages (PDF) are not shown anywhere.
- `src/lib/passages.ts` (now in `packages/reading`) holds the rules that group blocks into passages and passages into parts. With both
  translations on, every block of a book is shown, except the page numbers printed at the foot of its pages; `test/passages.test.ts` covers the odd cases.
- The reading themes (paper, sepia, night ink) apply only in the reader; `public/theme.js` sets them before the first paint.
- `/` goes to the search field of a screen; in the reader `/` and Ctrl/⌘F search the book, and a second Ctrl/⌘F is the browser's own.
- Footnotes are CSS floats in the margin, so those that would collide move down by themselves.
- Titles come from `almaktab books <id> --title-ur … --title-roman …`; without them the file's name shows.

Live it runs on Cloudflare: `worker/index.ts` and `wrangler.jsonc` do there what `nginx.conf` does in Docker.
