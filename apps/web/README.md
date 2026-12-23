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
| `/books/:id/:page` | A printed page: leads to the topic read there |

## Design rules

- **One line.** The alif of المكتب becomes the ruled line on every screen. Text stands left of it; what
  belongs beside the text, such as footnotes, stands in the margin, right of it.
- **One topic to a page.** A topic opens with its title over a rule that meets the line. A long one is divided
  into parts, between passages. The printed page is only named, for quoting.
- **Arabic first.** Only the Arabic shows until the reader switches on Urdu, Roman or both. A translation is
  smaller, grey, named, and ruled on the side it is read from. A passage printed without Arabic always shows.
- **References run on after their text**, small and grey. **Footnotes** are always open, beside their paragraph;
  on a phone under it.
- **Every Arabic word is a way in.** Clicking it says how often it stands in all books, and leads to the search.
- **Red** means only: you are here, this is what you searched for, a footnote, or a way on.
- Two typefaces (Amiri; Noto Nastaliq Urdu for Urdu). No cards, shadows, rounded corners or icons.
- One primary action per screen. Motion only explains a change.

## Good to know

- The app calls `/v1` on its own address. Vite (`ALMAKTAB_WEB_API`) and nginx pass it on to the API.
- The place in each book and the display settings stay in the browser (`localStorage`); there are no accounts.
- The API says which sections are topics (`topics` of a book). A chapter that is only a title opens with its
  first topic. A page whose text could not be read shows the printed page instead; pdf.js loads only then.
- `src/lib/passages.ts` holds the rules that group blocks into passages and passages into parts. With both
  translations on, every block of a book is shown; `test/passages.test.ts` covers the odd cases.
- Footnotes are CSS floats in the margin, so those that would collide move down by themselves.
- Titles come from `almaktab books <id> --title-ur … --title-roman …`; without them the file's name shows.
