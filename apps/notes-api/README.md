# Notes server

Accounts, and one backup of each person's notes that all their phones follow. Private, unlike the library's API: it has a
database and a user of its own (`almaktab_notes`), and the library's readers cannot open it.

| Endpoint | Does |
|---|---|
| `POST /v1/account` | New account; answers with a session |
| `POST /v1/session`, `/v1/session/end` | Sign in, sign out |
| `POST /v1/account/delete` | Deletes the account and all its notes, for good |
| `POST /v1/sync` | Takes what changed on a phone, answers with what it has not seen |

```bash
docker compose up -d notes-api        # http://localhost:4100; notes-setup makes the database first
npm test -w @almaktab/notes-api       # two phones against the server, in a database made for the run
```

- **Back up this database.** Books can be extracted again; notes cannot. Live: `npm run live backup`.
- **Before it is public:** https in front, `ALMAKTAB_NOTES_PASSWORD` set, `ALMAKTAB_NOTES_TRUST_PROXY=true` behind a proxy.
- There is no way yet to reset a forgotten password: that needs a service that sends email.
- Every change takes the next number of its owner's count (`users.rev`); phones ask for what is above the last they saw.
