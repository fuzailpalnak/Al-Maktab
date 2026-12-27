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
