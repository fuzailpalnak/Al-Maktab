# Al-Maktab

A digital library of Arabic, Urdu and Roman Urdu books: the original PDFs, their digital text, and
search across all of them.

| Folder | What it is |
|---|---|
| [`services/extractor`](services/extractor/README.md) | Python: turns PDFs into text in PostgreSQL. The only writer; owns the database schema |
| [`apps/api`](apps/api/README.md) | Node (Fastify, TypeScript): the public API for books, pages, PDFs and Arabic search. Read-only |
| [`apps/web`](apps/web/README.md) | React: the website for readers. Uses only the public API |
| [`packages/contracts`](packages/contracts/src/index.ts) | The API's JSON shapes and types, shared with the frontend |
| `data/`, `var/`, `secrets/`, `out/` | PDFs, font bank and backups, credentials, generated files. Not in git |

```bash
docker compose up -d --build                             # Postgres :5433, extractor API :8000, library API :4000, website :3000, workers
docker compose exec worker almaktab ingest-local /data   # queue the PDFs in ./data
docker compose exec worker almaktab books                # the books and their permanent ids
```
