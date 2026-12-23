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
| `/books/:id/:page#b12` | Reading, at a page and (from a search result) at a block |

## Design rules

- **One line.** The alif of المكتب becomes the ruled line on every screen. Text stands left of it; page
  numbers, references and footnotes stand in the margin, right of it.
- **Red** means only: you are here, this is what you searched for, a footnote, or read on.
- Two typefaces (Amiri; Noto Nastaliq Urdu for Urdu). No cards, shadows, rounded corners or icons.
- One primary action per screen. Motion only explains a change.

## Good to know

- The app calls `/v1` on its own address. Vite (`ALMAKTAB_WEB_API`) and nginx pass it on to the API.
- The place in each book and the display settings stay in the browser (`localStorage`); there are no accounts.
- Pages load a few at a time. A page whose text could not be read shows the printed page instead; pdf.js
  loads only when a printed page is needed.
- Footnotes are CSS floats in the margin, so notes that would collide move down by themselves.
- Titles come from `almaktab books <id> --title-ur … --title-roman …`; without them the file's name shows.
