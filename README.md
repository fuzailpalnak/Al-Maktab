# Al-Maktab

A digital library of Arabic, Urdu and Roman Urdu books: the original PDFs, their digital text, and
search across all of them.

| Folder | What it is |
|---|---|
| [`services/extractor`](services/extractor/README.md) | Python: turns PDFs into text in PostgreSQL. The only writer; owns the database schema |
| [`apps/api`](apps/api/README.md) | Node (Fastify, TypeScript): the public API for books, pages, PDFs and Arabic search. Read-only |
| [`apps/web`](apps/web/README.md) | React: the website for readers. Uses only the public API |
| [`apps/mobile`](apps/mobile/README.md) | React Native: the notes app for iPhone and Android. Works offline |
| [`apps/notes-api`](apps/notes-api/README.md) | Node: accounts and backup for the notes app, in a database of its own |
| [`packages/contracts`](packages/contracts/src/index.ts) | The API's JSON shapes and types, shared with the frontend |
| [`packages/reading`](packages/reading/src/index.ts) | Rules for reading and folding the text, shared by the website, the API and the app |
| `data/`, `var/`, `secrets/`, `out/` | PDFs, font bank and backups, credentials, generated files. Not in git |

```bash
docker compose up -d --build                             # Postgres :5433, extractor API :8000, library API :4000, website :3000, workers
docker compose exec worker almaktab ingest-local /data   # queue the PDFs in ./data
docker compose exec worker almaktab books                # the books and their permanent ids
```

## Live databases (Neon)

Two Neon projects, books and notes, both **Postgres 18** and in the **same region** (a region cannot be changed later).
Put their connection strings in `.env.live` (made from `.env.live.example`, never in git), then:

```bash
npm run live setup                        # logins, copy of this computer's books and notes, comparison; safe to repeat
npm run live check                        # sizes and access
npm run live people                       # who uses the app, and whose notes are in the cloud
npm run live backup                       # to var/backups/live; does nothing if nothing changed
npm run live extractor ingest-local /data # new PDFs, straight into the live books ...
npm run live -- extractor worker --once   # ... and their extraction
```

- `setup` also writes `ALMAKTAB_API_DATABASE_URL` and `ALMAKTAB_NOTES_DATABASE_URL`: what the hosted backends connect with.
- **Once live, add books to the live database only.** Notes hang on the ids in `texts`; books added here and there
  separately would give the same id to different texts. For the same reason never fill an empty database by extracting again.
- A free Neon project has 100 compute-hours a month and sleeps when nobody asks for anything. Hosts must watch
  `/health/live`; `/health/ready` asks the database and would keep it awake.
- Restore into an empty database: `pg_restore --no-owner --no-comments --single-transaction --exit-on-error -d <connection string> <file>`
  (the logins `almaktab_reader` or `almaktab_notes` must exist first).

## Signing in with Google

Everyone who uses the notes app signs in with Google. Once, at [console.cloud.google.com](https://console.cloud.google.com) (free, no card):

1. Make a project. Under "Google Auth Platform" give the app a name and a support email, and choose "External".
2. Under "Clients" make an OAuth client of the type **Web application** (also for the phone: the notes server speaks with Google, not the app).
   Authorized redirect URIs: `https://<address of the notes server>/v1/google/done` and, to try it here, `http://localhost:4100/v1/google/done`.
3. Put its ID and secret in `.env.live` as `ALMAKTAB_NOTES_GOOGLE_ID` and `ALMAKTAB_NOTES_GOOGLE_SECRET`, then `npm run deploy backends`.
4. Under "Audience" press "Publish app". The app asks only for name and email.

## Hosting (free plans, no card)

| Part | Where | Stays free within |
|---|---|---|
| Library and notes backends | Vercel Hobby, Singapore. Each packed into one file from `src/vercel.ts` | 1 million requests, 4 hours of computing and 100 GB of traffic a month |
| Website | Cloudflare Workers. `apps/web/worker` sends `/v1` on to the library backend | 100,000 `/v1` requests a day |

Once: make both accounts, then `npx vercel login` and `npx wrangler login`.

```bash
npm run deploy backends   # packs, sends and checks both; again after every change to them
npm run deploy website    # from here on the library is public
npm run live mobile       # the app on your phone, with the live library and notes
npm run live publish      # the app on Expo's servers: opens in Expo Go without this computer, for members of its Expo account only
```

- **Vercel Hobby is for non-commercial use only.** Before the project earns money in any way: `npm run deploy google` puts
  the backends on Google Cloud Run instead. That needs `gcloud`, a project with billing (a card), and its id as `GOOGLE_PROJECT` in `.env.live`.
- **The backends and the website can be opened by anyone who has their address.**
- The PDFs are not online (`ALMAKTAB_API_FILES_ROOT=none`): the website then leaves out the printed pages, and says so where a page's text could not be read.
- Vercel takes messages up to 4.5 MB; `SYNC_BYTES` keeps the notes backup below that.
