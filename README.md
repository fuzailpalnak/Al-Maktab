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
