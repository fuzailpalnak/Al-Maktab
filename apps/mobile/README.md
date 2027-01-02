# Notes app

Study the library's books and take notes on them, on iPhone and Android. React Native with Expo; one code for both.

```bash
docker compose up -d --build library-api notes-api   # books and backup; --build takes in changes to them
npm run mobile                                       # then scan the code with Expo Go, on the same Wi-Fi
npm run web -w @almaktab/mobile                      # in a browser, only to try things out: http://localhost:8081
npm test -w @almaktab/mobile                         # storage and note rules, without a phone
```

While developing, the phone finds both servers on the computer that runs `npm run mobile` (ports 4000 and 4100).
A released app needs `EXPO_PUBLIC_LIBRARY_URL` and `EXPO_PUBLIC_NOTES_URL`, with https.

## How it works

- **A note hangs on a text, not on a page.** Every verse, hadith and saying has a permanent key (`t:…`) that is the
  same in every book that prints it; other paragraphs (`p:…`) and sections (`s:…`) have keys in their own book. So a
  note shows wherever its text stands, and stays when a book is extracted again.
- **The same text in other words or another book** is found by `src/study/links.ts`: its Arabic words are laid beside those of every text
  here, so a chain before it, more text after it, harakat and spelling do not matter. `same` is linked without asking; `ask` needs a person,
  as من صام رمضان and من قام رمضان are two hadith with one word between them. **A wrong link is worse than a missed one.** Verses are known
  by their words (`src/study/quran.ts`), and by the surah and number after them where the words stand in several places: books misprint
  numbers. `src/study/quran-text.ts` is the file of the Tanzil Project (tanzil.net) letter for letter, with its notice; its terms forbid changing
  it and ask for the link on the help page. A test holds it to its checksum. `src/data/linking.ts` calls `store.link()` a moment
  after every change; it compares only what is new, in steps of about 10 ms, and keeps the pairs in the table `links`.
  - What a person said of two texts (`answers`: the same, not the same, or taken back) goes before what was found. Only this is backed up: links
    are found again on every phone.
  - Texts are linked in pairs, never in chains: a verse in two hadith does not make those one. Notes stay on their own text, and links only
    show them together: in a lesson as one line, "Also noted in…" (`src/reader/also-noted.tsx`), in Study under the name of their book
    (`notesElsewhere` in the store gives them the key of the text in this book), and in Notes as one row and one page.
  - "Is this the same text?" (`src/ui/same-text.tsx`) stands only on the text's page in Notes, and only when both texts have notes. Its two buttons
    look alike on purpose: nobody should be pushed to Yes. By hand any two texts can be linked there (`src/ui/link-text.tsx`).
  - `test/links.test.ts` holds it to 301 texts of our library that print their number in al-Bukhari, against those hadith from Shamela
    (`test/fixtures/bukhari.json`): run it after every change to the rules, and never lower its numbers to make it pass.
- **Taking a note** is the same everywhere: tap a word of a text or of a title, or slide across them, from first to last for
  all of it. Nothing on the page itself is a button for notes.
  `app/welcome.tsx`, the hint in the reader and the help pages teach this: change them together with it.
- **A text the teacher mentions**, a verse, hadith or saying, is added from the writing bar on a screen of its own (`src/reader/add-text.tsx`): the
  text on top, the note on it below, and one Save for both, as either can come first. It is a note like any other, at the words it was mentioned
  at; its columns `said_…` say what it is about. `said_key` is where the text is found (`q:64:16`, `w:<book of Shamela>:<page>`, or the key of a
  text here), NULL while it is still to be chosen (`app/choose/[id].tsx`, from Notes), `own` when only the person's words stand.
  - The rules are in `src/study/said.ts` (pure, `test/said.test.ts`), the field and what is found in `src/ui/find-text.tsx`. Verses are found in the
    Quran on the phone, by words in a row, also as they sound (س for ص), or by surah and number.
  - Hadith and sayings are looked for in the books here, then in all of Shamela (`passages` in `src/data/shamela.ts`). **Shamela always answers
    something, also to nonsense**: only what has most of the typed words close together is shown (`FITS`). Only those words are sent.
  - What a key says is kept in the table `mentioned`, on this phone only; the backup has the key and the typed words, never the text. Another
    phone knows the verses already and fetches the rest again (`mentioned` in `src/data/shamela.ts`).
  - It stands in `texts` too, under book 0, so it is linked like any text: a book that prints the verse shows one line under it
    (`src/reader/mentioned.tsx`), and Notes puts all notes on it together. There such a note has `mentionedAt`, the place it was written at.
  - The screens say before each tap what it does. The app never says who said something: books differ, so it shows the passage and its source.
- **Part of a text** is stored as word numbers and the words themselves. `locate` in `src/study/model.ts` finds them
  again in another book's printing.
- **Two ways into a book**, chosen on its cover (`app/(tabs)/index.tsx`), never inside it: the pencil to take notes, the open book
  to study. Both show the book through `app/read/[id].tsx`; its address says how: `study` to study, `at` for a place, `notebook`
  for the teacher whose lesson it is, `only` to study one teacher. Studying goes through `useStudy` (`src/ui/study-book.tsx`), which
  says so when a book has no notes yet. A book opens with a fade (`app/_layout.tsx`), and its page settles (`Settle`): nothing slides in.
- **Whose lesson it is** is asked before a book opens for notes. Every way in goes through `useTakeNotes` (`src/ui/take-notes.tsx`):
  never push `/read/…` for taking notes yourself. It asks every time, also when there is only one teacher. An open book asks again
  when the app comes back to it after three hours or on another day (`lesson` in the store).
- **Teachers.** A teacher of a book is a row in `notebooks` (older apps made several for one name: `Teacher.ids`). A note stands in
  `notebook_id` and in those listed in `also`. A name with a small arrow can be tapped to change it or to add another
  (`src/ui/choose-teacher.tsx`). "Also" while writing is for that one note; the next goes to the teacher of the lesson again.
  Everyone has a colour, by the order they were first studied under (`src/ui/teachers.tsx`).
- **Taking notes** (`src/reader/write.tsx`) marks the words that have notes, whoever taught them. A tap on one shows
  what every teacher taught about it, over the field for more.
  - Nothing comes up while a finger still slides; the bar waits until it is lifted (`sliding`). Then the page moves so that the chosen words stay
    in sight (`keepInSight`).
  - The bar never grows over the room above the keyboard: what was noted before gives way and Save stays in sight. Whether the keyboard is up is
    asked of the phone (`useKeyboardState`), never told by the focus of the field: after another app was open the field does not hear of it.
  - A note closed before it is saved is kept with its place (`left`), and "Go on" leads back to it.
- **Yellow and blue.** Words with notes are marked yellow, chosen ones in a stronger yellow. Blue is only for references: notes that were taken
  somewhere else and stand here because the text is the same or was mentioned (`isReference` in `src/study/model.ts`). Each stands in a
  `Reference` (`src/ui/reference.tsx`), which says why it is here and names the book and section. Use it wherever such a note is shown.
  The section comes from `notes.section`, kept on this phone only, or else from the first place the text stands at in its book (`texts.section`).
- **Bookmarks** (`src/ui/bookmarks.tsx`, table `bookmarks`) are places in a book, by the key of their row, on this phone only: the server
  does not know them.
- **Touch feedback** is all in `src/ui/touch.ts`, one feeling for each meaning. `Button` and `IconButton` have it already.
- **Studying** (`src/reader/study.tsx`) only shows notes; nothing can be added or changed there. It begins with the list of all
  texts with notes (`app/study/[id].tsx`). The notes stand right under their text, those from other books too, and Next goes from
  text to text. A text that stands in the book twice is studied where its note was taken (`stopsOf`). Where it stopped is in `meta` (`study:…`), apart from the place of the lessons (`place:…`).
- **The page** (`src/reader/row-view.tsx`, for both): sections stand in ink under a line with the star, those inside them in a
  lighter tone under a plain line. Printed numbers are left out. What is on the book's first page is set as a title page.
  `src/reader/book-list.ts` finds and keeps the place in the book.
- **Getting a book** begins with which library (`app/library/index.tsx`): that of Sheikh Abu Zaid, which is our own, or Shamela. Names and
  colours of both are in `src/ui/libraries.ts`. `app/library/[from].tsx` shows one of them and never searches the other, so that it is
  always clear where a book comes from; an Arabic name that our library does not have can be looked for in Shamela with one tap.
- **Our library** fetches the names of the books, never the books. The last list shows at once while the new one
  is on its way; one book is fetched when it is added, and only added books are on the phone (about 0.3 MB each).
- **Books of Shamela** (shamela.ws) are found by their Arabic names. The phone fetches them from Shamela
  itself and keeps them; **they never reach our servers or databases**, only the notes do. Their number is 1,000,000,000 plus the one at
  Shamela, so the notes server treats them like any other book.
  - `src/study/shamela.ts` reads Shamela's pages into sections and texts (pure, tested), `src/data/shamela.ts` fetches, four requests at a
    time. These two and `fromShamela` in `src/data/api.ts` are all that knows Shamela. It has no documented interface: these are the addresses
    its own website uses, so they can change. It plans a download for developers, and gives keys for another one on request.
  - Up to 200 pages (`WHOLE`) a book comes at once. A longer one comes in parts of up to 30 pages (table `parts`): its contents first
    (`src/ui/chapters.tsx`), then what is opened, then the next pages while reading (`src/reader/by-part.tsx`). Study, Notes and Revise
    open only the parts that have notes.
  - The keys of its texts and titles say on which page they stand (`p:<book>:<page>:…`), so a new phone fetches the pages with notes again.
    They are its own: a hadith in it is found in our library by its words, see above.
  - Its search gives names only. The author of each book found is read from the book's own page a moment later (`authors`), behind
    everything someone waits for, and is remembered in `meta` (`author:…`).
  - A browser is not let in by Shamela: there `metro.config.cjs` passes the requests on. Restart `npm run mobile` after changing that file.
- **Waiting** is shown by `src/ui/loading.tsx`: `Loading` for a screen (only after a moment, so that quick ones do not flicker),
  `Working` for a line, and `busy` on a `Button` for what it began, which also keeps it from being pressed twice.
- **Under every note** (`src/ui/note-meta.tsx`): under whom it was learned, the day, date and time it was written, and its book.
  These come from `created_at` and the notebooks, so older notes have them too, and they are backed up.
- **Footnotes** have their number after the word they explain (`word` in the library's answer) and open right under the
  text. Books saved before the library knew the word are fetched again when the app starts (`fetchPlaces`).
- **Notes** (`app/(tabs)/notes.tsx`) lists every text and title with notes once, however many books print it, also in other words, and under it each
  book it was noted in, by name, with a note from there. `app/text/[key].tsx` shows one with all notes on it, book by book, and
  those on a word when it is tapped. What a text is called comes from the table `texts`, made from the book whenever it is saved
  (`#index` in `src/data/store.ts`). The library marks only verses; the rest is told by the words (`kindsOf` in `src/study/model.ts`).
- **Search** is that same list, only shorter (`notedTexts` with words): it looks in the notes, their texts and translations, and the
  names of teachers and books. Texts without notes are not searched.
- **Removing a book** (the bin on its cover) goes through `useRemoveBook` (`src/ui/remove-book.tsx`), which always asks. A book with notes
  goes with its notes, or only the notes go. Deleting single notes never removes a book, as a new one has none either.
  `deleteNotesIn` empties the notes and keeps only a mark of each, so that the next backup empties them on the server and on other
  phones too. `removeBook` also marks its teachers as deleted, or the book would be fetched again (`missing`). On another phone the book
  itself stays, without notes. A note written there meanwhile brings the teacher and the book back (`bringBack`). A single note keeps its words when it is deleted, for "Undo"; the server drops them after 30 days.
- **Help** (`app/help/`) is all in `src/study/help.ts`. It names buttons as the app does: change both together.
- **Revising** follows FSRS, the Free Spaced Repetition Scheduler (`src/study/schedule.ts`, pure; only its model of memory is used,
  from `ts-fsrs/models/fsrs-6`). One text has one schedule (table `reviews`), whichever books print it; revising one book is the same schedule, filtered.
  - A day is every text that is due, and new ones only to fill it up to eight (`planOf`): so it stays near one round a day, with a thousand
    noted texts too. A book with nothing for today goes on with its new texts, then ahead of time.
  - Forgot, With effort and I knew it are "again", "hard" and "good". Only the first answer of a day counts; what was forgotten comes
    back at the end of the round to practise. A note newer than the last answer makes its text due at once.
  - Days are counted in the phone's own time, whole days, at most a year. FSRS-7 is left out on purpose: it brings texts back within minutes.
  - The schedule is backed up, once a round and not at every answer. Of two phones the later answer stands. `review_log` has every answer, on this
    phone only: from it the schedule could be fitted to the person one day.
- **The first launch** shows `app/welcome.tsx` once, after signing in (`welcomed` in the `meta` table). The books page
  then goes on from the place last read (`last`).
- **The phone comes first.** Books and notes are in SQLite (`src/data/store.ts`) and every screen reads from there.
  Nothing needs internet but getting a book, or more of a long one, and backing up. What is being typed is kept too.
- **Signing in** with Google comes once, right after the splash (`app/(tabs)/_layout.tsx` sends to `app/sign-in.tsx`), then the
  welcome lesson. The screen begins with the splash's last picture and moves on from it. It ends with "Your notes are safe", or for
  people without a place "Everything is ready for you"; later the account page says which. `src/data/google.ts` opens the
  notes server in the phone's browser, so it works in Expo Go too. Google does not lead back to a server at a home address: on a phone
  try it with `npm run live mobile`, or go on without signing in, which only a development build offers.
- **Only people with a place are backed up** (`session.cloud`, see `apps/notes-api/README.md`); the account page tells the others that
  their notes are on this phone only. `owner` in `meta` says whose notes these are, so that another account cannot take them in.
- **Backup** (`src/data/sync.ts`) sends what changed and takes in what is new. A note changed on two phones is kept twice;
  teachers added on two phones are put together. Update the notes server before the app: an older one does not keep `also` or `said`, and the
  phone holds such notes back until it does.

## Layout

`app/` the screens, by address; `app/(tabs)` the three behind the bar at the bottom. `src/reader/` a book open to write or to study. `src/study/` rules, pure. `src/data/` storage, servers, sync. `src/ui/` what things look
like: colours, typefaces and sizes are all in `src/ui/theme.ts`.
Inside the reader take colours from `useColor()`, never from `color`: only so do they follow the night page.

## Good to know

- `src/data/sql.ts` holds the phone's database steps. Never change one that has been released; add another.
- Sideways slides select words and up or down scrolls (`src/ui/unit-text.tsx`). Each word is a view of its own.
- Draw behind a card only with `Surface` and `Pattern`. An `Svg` with a width of 100% leaves out the card's padding on a
  phone, but not in a browser, so the mistake shows only on a phone.
- `src/ui/splash.tsx` begins with the star as the phone's own splash shows it (`app.json`): change both together.
- Functions given to `UnitText` must stay the same between renders, or a slide ends as soon as it selects something.
- React Native needs exactly the React version it was built for: see `overrides` in the root `package.json`.
