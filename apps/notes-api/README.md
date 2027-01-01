# Notes server

Accounts, and one backup of each person's notes that all their phones follow. Private, unlike the library's API: it has a
database and a user of its own (`almaktab_notes`), and the library's readers cannot open it.

| Endpoint | Does |
|---|---|
| `GET /v1/google/start`, `/v1/google/done` | Signing in, in the phone's browser: to Google and back to the app with a ticket |
| `POST /v1/session`, `/v1/session/end` | Trades the ticket for a session; signs out |
| `POST /v1/me` | Whether this person has a place |
| `POST /v1/account/delete` | Deletes the account and all its notes, for good |
| `POST /v1/sync` | Takes what changed on a phone, answers with what it has not seen |

```bash
docker compose up -d notes-api        # http://localhost:4100; notes-setup makes the database first
npm test -w @almaktab/notes-api       # two phones against the server, in a database made for the run
```

- **Back up this database.** Books can be extracted again; notes cannot. Live: `npm run live backup`.
- **Before it is public:** https in front, `ALMAKTAB_NOTES_PASSWORD` set, `ALMAKTAB_NOTES_TRUST_PROXY=1` behind one proxy.
- `answers` holds what people said of two texts (the same or not): two keys and a yes or no, never words. An app from before there were
  any gets none and passes over their numbers; its update makes it ask for everything once more.
- `reviews` holds how well each text is remembered and the day it comes back: its key and a few numbers. For an older app it works like `answers`.
- Every change takes the next number of its owner's count (`users.rev`); phones ask for what is above the last they saw.

## Who has a place, and how much room it takes

- **The first 10 people who sign in have a place** (`ALMAKTAB_NOTES_PLACES`, default in `src/config.ts`). Everyone else is in `users`
  too, but the server takes no notes from them; they stay on the phone. With more places, those who waited longest get them,
  and their notes go up by themselves within a day.
- **A note takes about 0.7 kB** (measured 2026-12-29: 250 letters, half of them Urdu, with its indexes). Books are never copied: a
  note only says which text it is on. So room grows with what people write, not with the library. 10,000 such notes are some 7 MB.
- **Nobody can take more than 50 MB** (`ALMAKTAB_NOTES_PLACE_SIZE`). Places times this must stay well below the database's
  limit (Neon: 1 GB): when it is full nobody can write, and its history counts too.
- Deleted notes lose their words after 30 days; only their mark stays, for phones that have not heard of it yet.
- **The hours matter more than the room.** Neon's free 100 compute-hours are about 400 hours awake a month at its smallest size, and each
  request keeps it awake for 5 minutes. That is why phones without a place ask only once a day and an idle app every half hour.
