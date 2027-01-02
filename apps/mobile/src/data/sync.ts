import type { Me, Session, SignIn, SyncAnswer, SyncNote, SyncNotebook, SyncReply, SyncRequest, SyncReview, SyncSaid } from "@almaktab/contracts";
import type { Sql } from "./sql.ts";
import { searchText, type Store } from "./store.ts";

/** How the notes server is called; `status` on an error is what it answered. */
export type Post = <T>(path: string, body: unknown, token?: string) => Promise<T>;
export interface Vault { read(): Promise<Session | null>; write(session: Session | null): Promise<void> }
/** Whose notes are on this phone. Kept when a session ends, so that nobody else's account takes them in. */
export interface Owner { id: string; email: string }
export type SyncState = { /** False until it is known who is signed in */ opened: boolean; /** Nobody has signed in here yet: that comes before anything else */ owner: Owner | null; session: Session | null; busy: boolean; /** Why the last try failed */ error: string; at: number | null; /** Books being fetched for notes that came from the server */ getting: number };

const DAY = 86_400_000;
const BATCH = 200, BYTES = 1_500_000; // as SYNC_BATCH and SYNC_BYTES in the contracts, which are not loaded on the phone
/** At most, an Arabic letter being two bytes and a few signs three. */
const bytes = (n: SyncNote) => 600 + 3 * (n.quote.length + n.heading.length + n.body.length) + 40 * (n.also?.length ?? 0) + 3 * (n.said?.words.length ?? 0);
const REVIEW = "target, rev, updated_at AS updatedAt, stability, difficulty, last_at AS lastAt, due_day AS dueDay, reps";
type Flags = { deleted: number; dirty: number };

const notebooks = {
  table: "notebooks", columns: ["book_id", "professor", "started_at"],
  select: `SELECT id, rev, deleted, updated_at AS updatedAt, book_id AS bookId, professor, started_at AS startedAt, dirty FROM notebooks`,
  read: (r: SyncNotebook) => r,
  values: (n: SyncNotebook) => [n.bookId, n.professor, n.startedAt],
  same: (a: SyncNotebook, b: SyncNotebook) => a.professor === b.professor && a.deleted === b.deleted,
};
const notes = {
  table: "notes", columns: ["notebook_id", "book_id", "target", "word_from", "word_to", "quote", "heading", "body", "search", "created_at", "also", "said_kind", "said_key", "said_words"],
  select: `SELECT id, rev, deleted, updated_at AS updatedAt, notebook_id AS notebookId, book_id AS bookId, target, word_from AS "from", word_to AS "to", quote, heading, body, created_at AS createdAt, also, said_kind AS kind, said_key AS key, said_words AS words, dirty FROM notes`,
  read: ({ kind, key, words, ...r }: SyncNote & { kind?: SyncSaid["kind"] | null; key?: string | null; words?: string | null }): SyncNote => ({ ...r, also: JSON.parse(r.also as unknown as string) as string[], said: kind ? { kind, key: key ?? null, words: words ?? "" } : null }),
  values: (n: SyncNote) => [n.notebookId, n.bookId, n.target, n.from, n.to, n.quote, n.heading, n.body, searchText(n), n.createdAt, JSON.stringify(n.also ?? []), n.said?.kind ?? null, n.said?.key ?? null, n.said?.words ?? null],
  same: (a: SyncNote, b: SyncNote) => a.body === b.body && a.deleted === b.deleted && a.notebookId === b.notebookId && String(a.also) === String(b.also) && JSON.stringify(a.said ?? null) === JSON.stringify(b.said ?? null),
};
type Kind<T> = { table: string; columns: string[]; select: string; read: (row: T) => T; values: (row: T) => (string | number | null)[]; same: (a: T, b: T) => boolean };

/** Keeps this phone and the notes server the same. Everything works without it; it only follows. */
export class Sync {
  readonly #store: Store;
  readonly #post: Post;
  readonly #vault: Vault;
  readonly #listeners = new Set<() => void>();
  #running: Promise<void> | null = null;
  #again = false;
  /** The server is from before schedules were backed up: they wait here, and nobody asks it again just for them. */
  #noReviews = false;
  /** The same for the texts that notes are about. */
  #noSaid = false;
  state: SyncState = { opened: false, owner: null, session: null, busy: false, error: "", at: null, getting: 0 };

  constructor(store: Store, post: Post, vault: Vault) {
    this.#store = store;
    this.#post = post;
    this.#vault = vault;
  }
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; };
  #set(next: Partial<SyncState>) { this.state = { ...this.state, ...next }; for (const l of this.#listeners) l(); }

  /** So many books are still on their way. */
  getting(books: number): void { if (books !== this.state.getting) this.#set({ getting: books }); }

  async open(): Promise<void> {
    const session = await this.#vault.read();
    let owner = await this.#store.recall<Owner>("owner");
    if (session && !owner) await this.#store.remember("owner", owner = { id: session.userId, email: session.email });
    this.#set({ opened: true, owner, session, at: await this.#store.recall<number>("synced") });
  }

  async signIn(proof: SignIn): Promise<void> {
    const session = await this.#post<Session>("/v1/session", proof), owner = { id: session.userId, email: session.email }, before = this.state.owner;
    const other = !!before?.id && before.id !== owner.id;
    if (other && before.email !== owner.email && await this.notes()) {
      await this.#post("/v1/session/end", {}, session.token).catch(() => undefined);
      throw new Error(`The notes on this phone belong to ${before.email}. Sign in with that account.`);
    }
    if (other) await this.#unsent(); // also the same person with a new account: nothing here is on the server
    await this.#store.remember("owner", owner);
    await this.#vault.write(session);
    this.#set({ session, owner, error: "" });
    await this.run();
  }
  /** Goes on without an account. Only for trying the app out where the server cannot be signed in to. */
  async skip(): Promise<void> {
    const owner = { id: "", email: "" };
    await this.#store.remember("owner", owner);
    this.#set({ owner });
  }
  async #cloud(cloud: boolean): Promise<void> {
    const { session } = this.state;
    if (!session || session.cloud === cloud) return;
    const next = { ...session, cloud };
    await this.#vault.write(next);
    this.#set({ session: next });
  }
  /** Backs up; without a place it asks, once a day or `now`, whether there is one. */
  async follow(now = false): Promise<void> {
    const { session } = this.state;
    if (!session) return;
    if (!session.cloud) {
      const asked = await this.#store.recall<number>("asked") ?? 0, at = Date.now();
      if (!now && at >= asked && at - asked < DAY) return;
      try {
        const { cloud } = await this.#post<Me>("/v1/me", {}, session.token);
        await this.#store.remember("asked", at);
        await this.#cloud(cloud);
      } catch (e) {
        if ((e as { status?: number }).status === 401) await this.#ended();
        return; // no internet: next time
      }
    }
    await this.run();
  }
  /** The server does not know this session any more. The notes stay here, and so does whose they are. */
  async #ended(): Promise<void> {
    await this.#vault.write(null);
    this.#set({ session: null });
  }
  /** Takes the notes off this phone, but never before all of them are on the server. */
  async signOut(): Promise<void> {
    await this.run();
    if (await this.notes() && (this.state.error || await this.waiting())) throw new Error("Some notes are not backed up yet. Connect to the internet and try again.");
    const { session } = this.state;
    if (session) await this.#post("/v1/session/end", {}, session.token).catch(() => undefined);
    await this.#forget();
  }
  /** The account and its notes on the server are gone; what is on this phone stays. */
  async deleteAccount(): Promise<void> {
    const { session } = this.state;
    if (!session) return;
    await this.#post("/v1/account/delete", {}, session.token);
    await this.#vault.write(null);
    await this.#unsent();
    this.#set({ session: null, owner: null, at: null, error: "" });
  }
  /** As if nothing here had ever been sent. */
  async #unsent(): Promise<void> {
    await this.#store.db.transaction(async (sql) => {
      await sql.exec("UPDATE notebooks SET rev = 0, dirty = 1; UPDATE notes SET rev = 0, dirty = 1; UPDATE answers SET rev = 0, dirty = 1; UPDATE reviews SET rev = 0, dirty = 1; DELETE FROM meta WHERE key IN ('since', 'synced', 'owner', 'asked')");
    });
  }
  async #forget() {
    await this.#vault.write(null);
    await this.#store.db.transaction(async (sql) => {
      await sql.exec("DELETE FROM notes; DELETE FROM notebooks; DELETE FROM reviews; DELETE FROM review_log; DELETE FROM answers; DELETE FROM links; DELETE FROM met; DELETE FROM mentioned; DELETE FROM bookmarks; DELETE FROM texts WHERE book_id = 0; DELETE FROM meta WHERE key IN ('since', 'synced', 'owner', 'asked', 'last') OR key LIKE 'draft:%' OR key LIKE 'lessons:%'");
    });
    this.#set({ session: null, owner: null, at: null, error: "" });
    this.#store.changed();
  }
  /** How many notes are only on this phone. */
  async waiting(): Promise<number> {
    return (await this.#store.db.get<{ n: number }>("SELECT count(*) AS n FROM notes WHERE dirty = 1"))!.n;
  }
  /** Whether anything here is newer than on the server, also what is not a note. */
  async unsent(): Promise<boolean> {
    return !!(await this.#store.db.get(`SELECT 1 FROM notes WHERE dirty = 1${this.#noSaid ? " AND said_kind IS NULL" : ""} UNION ALL SELECT 1 FROM answers WHERE dirty = 1${this.#noReviews ? "" : " UNION ALL SELECT 1 FROM reviews WHERE dirty = 1"} LIMIT 1`));
  }

  /** How many notes there are on this phone. */
  async notes(): Promise<number> {
    return (await this.#store.db.get<{ n: number }>("SELECT count(*) AS n FROM notes WHERE deleted = 0"))!.n;
  }

  /** One at a time; asked for again while running, it goes round once more. */
  run(): Promise<void> {
    if (!this.state.session?.cloud) return Promise.resolve();
    if (this.#running) { this.#again = true; return this.#running; }
    this.#running = (async () => {
      this.#set({ busy: true });
      try {
        do { this.#again = false; await this.#round(); } while (await this.#store.bringBack() || this.#again);
        const at = Date.now();
        await this.#store.remember("synced", at);
        this.#set({ busy: false, error: "", at });
      } catch (e) {
        const { message, status } = e as Error & { status?: number };
        if (status === 401) await this.#ended();
        if (status === 403) await this.#cloud(false);
        this.#set({ busy: false, error: message });
      } finally {
        this.#running = null;
      }
    })();
    return this.#running;
  }

  async #round(): Promise<void> {
    for (let more = true; more;) {
      const { db } = this.#store, token = this.state.session!.token;
      const since = await this.#store.recall<number>("since") ?? 0;
      const read = async <T>(kind: Kind<T>) => (await db.all<T & Flags>(`${kind.select} WHERE dirty = 1 ORDER BY updated_at LIMIT ${BATCH}`))
        .map(({ dirty: _, ...row }) => kind.read({ ...row, deleted: !!row.deleted } as unknown as T));
      const waiting = await read(notes);
      let size = 0;
      const fitting = waiting.filter((n, i) => (size += bytes(n)) <= BYTES || i === 0);
      const body: SyncRequest = { since, notebooks: await read(notebooks), notes: fitting, answers: (await db.all<SyncAnswer>(`SELECT a, b, rev, updated_at AS updatedAt, same FROM answers WHERE dirty = 1 ORDER BY updated_at LIMIT ${BATCH}`)).map((n) => ({ ...n, same: !!n.same, deleted: n.same === null })),
        reviews: await db.all<SyncReview>(`SELECT ${REVIEW} FROM reviews WHERE dirty = 1 ORDER BY updated_at LIMIT ${BATCH}`) };
      const reply = await this.#post<SyncReply>("/v1/sync", body, token);
      this.#noSaid = false;
      let old = 0;
      await db.transaction(async (sql) => {
        for (const n of reply.notebooks) await take(sql, notebooks, n, body.notebooks.find((x) => x.id === n.id));
        const sent = new Map(body.notes.map((n) => [n.id, n]));
        for (const n of reply.notes) {
          // a server from before notes could have several teachers loses them: this phone keeps its own, to send again
          const own = sent.get(n.id), noSaid = n.said === undefined, mine = n.also && !noSaid ? null : own;
          if (noSaid && own?.said) this.#noSaid = true;
          if (mine && (!n.also && (mine.also?.length || mine.notebookId !== n.notebookId) || noSaid && mine.said) && mine.body === n.body && mine.deleted === n.deleted) {
            old++;
            await sql.run("UPDATE notes SET rev = ? WHERE id = ?", n.rev, n.id);
          } else await take(sql, notes, n, own);
        }
        for (const n of reply.answers ?? []) await takeAnswer(sql, n, body.answers!.find((x) => x.a === n.a && x.b === n.b));
        for (const n of reply.reviews ?? []) await takeReview(sql, n, body.reviews!.find((x) => x.target === n.target));
        await this.#store.remember("since", reply.rev, sql);
      });
      this.#noReviews = !reply.reviews;
      if (reply.notebooks.length || reply.notes.length || reply.answers?.length || reply.reviews?.length) this.#store.changed();
      more = reply.more || !old && (waiting.length === BATCH || fitting.length < waiting.length || body.notebooks.length === BATCH || !!reply.answers && body.answers!.length === BATCH || !!reply.reviews && body.reviews!.length === BATCH);
    }
  }
}

/** Puts the server's version of a row in place, unless the row was changed here while the answer was on its way. */
async function take<T extends SyncNote | SyncNotebook>(sql: Sql, kind: Kind<T>, row: T, sent: T | undefined): Promise<void> {
  const here = await sql.get<{ dirty: number; updated_at: number }>(`SELECT dirty, updated_at FROM ${kind.table} WHERE id = ?`, row.id);
  if (here?.dirty && here.updated_at !== sent?.updatedAt) {
    // the server has what we sent: the newer change builds on it. Otherwise it goes up as a change to an
    // older version, and the server keeps both.
    if (sent && kind.same(sent, row)) await sql.run(`UPDATE ${kind.table} SET rev = ? WHERE id = ?`, row.rev, row.id);
    return;
  }
  const columns = ["rev", "deleted", "updated_at", ...kind.columns];
  await sql.run(`INSERT INTO ${kind.table} (id, dirty, ${columns.join(", ")}) VALUES (?, 0, ${columns.map(() => "?").join(", ")})
    ON CONFLICT (id) DO UPDATE SET dirty = 0, ${columns.map((c) => `${c} = excluded.${c}`).join(", ")}`,
  row.id, row.rev, row.deleted ? 1 : 0, row.updatedAt, ...kind.values(row));
}
/** The same for an answer: of two, the later one stands. A server from before there were any sends none, and they wait here. */
async function takeAnswer(sql: Sql, row: SyncAnswer, sent: SyncAnswer | undefined): Promise<void> {
  const here = await sql.get<{ dirty: number; updated_at: number }>("SELECT dirty, updated_at FROM answers WHERE a = ? AND b = ?", row.a, row.b);
  if (here?.dirty && here.updated_at !== sent?.updatedAt && here.updated_at >= row.updatedAt) await sql.run("UPDATE answers SET rev = ? WHERE a = ? AND b = ?", row.rev, row.a, row.b);
  else await sql.run(`INSERT INTO answers (a, b, same, updated_at, rev, dirty) VALUES (?, ?, ?, ?, ?, 0)
    ON CONFLICT (a, b) DO UPDATE SET same = excluded.same, updated_at = excluded.updated_at, rev = excluded.rev, dirty = 0`, row.a, row.b, row.deleted ? null : row.same ? 1 : 0, row.updatedAt, row.rev);
}
/** The same for how a text is remembered: of two phones the later answer stands. */
async function takeReview(sql: Sql, row: SyncReview, sent: SyncReview | undefined): Promise<void> {
  const here = await sql.get<{ dirty: number; updated_at: number }>("SELECT dirty, updated_at FROM reviews WHERE target = ?", row.target);
  if (here?.dirty && here.updated_at !== sent?.updatedAt && here.updated_at >= row.updatedAt) await sql.run("UPDATE reviews SET rev = ? WHERE target = ?", row.rev, row.target);
  else await sql.run(`INSERT INTO reviews (target, stability, difficulty, last_at, due_day, reps, updated_at, rev, dirty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    ON CONFLICT (target) DO UPDATE SET stability = excluded.stability, difficulty = excluded.difficulty, last_at = excluded.last_at, due_day = excluded.due_day, reps = excluded.reps, updated_at = excluded.updated_at, rev = excluded.rev, dirty = 0`,
  row.target, row.stability, row.difficulty, row.lastAt, row.dueDay, row.reps, row.updatedAt, row.rev);
}
