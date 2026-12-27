# Notes app

Study the library's books and take notes on them, on iPhone and Android. React Native with Expo; one code for both.

```bash
docker compose up -d library-api notes-api   # books and backup
npm run mobile                               # then scan the code with Expo Go, on the same Wi-Fi
npm run web -w @almaktab/mobile              # in a browser, only to try things out: http://localhost:8081
npm test -w @almaktab/mobile                 # storage and note rules, without a phone
```

While developing, the phone finds both servers on the computer that runs `npm run mobile` (ports 4000 and 4100).
A released app needs `EXPO_PUBLIC_LIBRARY_URL` and `EXPO_PUBLIC_NOTES_URL`, with https.

## How it works

- **A note hangs on a text, not on a page.** Every verse, hadith and saying has a permanent key (`t:…`) that is the
  same in every book that prints it; other paragraphs (`p:…`) and sections (`s:…`) have keys in their own book. So a
  note shows wherever its text stands, and stays when a book is extracted again.
- **Part of a text** is stored as word numbers and the words themselves. `locate` in `src/study/model.ts` finds them
  again in another book's printing.
- **A notebook** is one book with one professor. While writing, only its own notes are shown; studying shows them all.
- **Revising** goes in rounds of eight texts, from one book or all: never remembered first, then the longest ago
  (`round` in `src/data/store.ts`). When a text was remembered is kept on this phone only; it is not backed up.
- **The first launch** shows `app/welcome.tsx` and `app/learn.tsx` once (`welcomed` in the `meta` table). The books page
  then goes on from the place last read (`last`).
- **The phone comes first.** Books and notes are in SQLite (`src/data/store.ts`) and every screen reads from there.
  Nothing needs internet but getting a book and backing up. What is being typed is kept too.
- **Backup** (`src/data/sync.ts`) sends what changed and takes in what is new. A note changed on two phones is kept twice.

## Layout

`app/` the screens, by address; `app/(tabs)` the three behind the bar at the bottom. `src/study/` rules, pure. `src/data/` storage, servers, sync. `src/ui/` what things look
like: colours, typefaces and sizes are all in `src/ui/theme.ts`.

## Good to know

- `src/data/sql.ts` holds the phone's database steps. Never change one that has been released; add another.
- Sideways slides select words and up or down scrolls (`src/ui/unit-text.tsx`). Each word is a view of its own.
- `src/ui/splash.tsx` begins with the star as the phone's own splash shows it (`app.json`): change both together.
- Functions given to `UnitText` must stay the same between renders, or a slide ends as soon as it selects something.
- React Native needs exactly the React version it was built for: see `overrides` in the root `package.json`.
