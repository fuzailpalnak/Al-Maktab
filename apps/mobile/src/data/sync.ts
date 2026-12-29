import type { Credentials, Session, SyncNote, SyncNotebook, SyncReply, SyncRequest } from "@almaktab/contracts";
import type { Sql } from "./sql.ts";
import { searchText, type Store } from "./store.ts";

/** How the notes server is called; `status` on an error is what it answered. */
export type Post = <T>(path: string, body: unknown, token?: string) => Promise<T>;
export interface Vault { read(): Promise<Session | null>; write(session: Session | null): Promise<void> }
export type SyncState = { session: Session | null; busy: boolean; /** Why the last try failed */ error: string; at: number | null; /** Books being fetched for notes that came from the server */ getting: number };

const BATCH = 200, BYTES = 1_500_000; // as SYNC_BATCH and SYNC_BYTES in the contracts, which are not loaded on the phone
/** At most, an Arabic letter being two bytes and a few signs three. */
const bytes = (n: SyncNote) => 600 + 3 * (n.quote.length + n.heading.length + n.body.length) + 40 * (n.also?.length ?? 0);
type Flags = { deleted: number; dirty: number };

const notebooks = {
  table: "notebooks", columns: ["book_id", "professor", "started_at"],
  select: `SELECT id, rev, deleted, updated_at AS updatedAt, book_id AS bookId, professor, started_at AS startedAt, dirty FROM notebooks`,
  read: (r: SyncNotebook) => r,
  values: (n: SyncNotebook) => [n.bookId, n.professor, n.startedAt],
  same: (a: SyncNotebook, b: SyncNotebook) => a.professor === b.professor && a.deleted === b.deleted,
};
const notes = {
  table: "notes", columns: ["notebook_id", "book_id", "target", "word_from", "word_to", "quote", "heading", "body", "search", "created_at", "also"],
  select: `SELECT id, rev, deleted, updated_at AS updatedAt, notebook_id AS notebookId, book_id AS bookId, target, word_from AS "from", word_to AS "to", quote, heading, body, created_at AS createdAt, also, dirty FROM notes`,
  read: (r: SyncNote) => ({ ...r, also: JSON.parse(r.also as unknown as string) as string[] }),
  values: (n: SyncNote) => [n.notebookId, n.bookId, n.target, n.from, n.to, n.quote, n.heading, n.body, searchText(n), n.createdAt, JSON.stringify(n.also ?? [])],
  same: (a: SyncNote, b: SyncNote) => a.body === b.body && a.deleted === b.deleted && a.notebookId === b.notebookId && String(a.also) === String(b.also),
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
  state: SyncState = { session: null, busy: false, error: "", at: null, getting: 0 };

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
    this.#set({ session: await this.#vault.read(), at: await this.#store.recall<number>("synced") });
  }

  async signIn(who: Credentials, isNew: boolean): Promise<void> {
    const session = await this.#post<Session>(isNew ? "/v1/account" : "/v1/session", who);
    await this.#vault.write(session);
    this.#set({ session, error: "" });
    await this.run();
  }
  /** Takes the notes off this phone, but never before all of them are on the server. */
  async signOut(): Promise<void> {
    await this.run();
    if (this.state.error || await this.waiting()) throw new Error("Some notes are not backed up yet. Connect to the internet and try again.");
    const { session } = this.state;
    if (session) await this.#post("/v1/session/end", {}, session.token).catch(() => undefined);
    await this.#forget();
  }
  /** The account and its notes on the server are gone; what is on this phone stays. */
  async deleteAccount(password: string): Promise<void> {
    const { session } = this.state;
    if (!session) return;
    await this.#post("/v1/account/delete", { email: session.email, password });
    await this.#vault.write(null);
    await this.#store.db.transaction(async (sql) => {
      await sql.exec("UPDATE notebooks SET rev = 0, dirty = 1; UPDATE notes SET rev = 0, dirty = 1; DELETE FROM meta WHERE key IN ('since', 'synced')");
    });
    this.#set({ session: null, at: null, error: "" });
  }
  async #forget() {
    await this.#vault.write(null);
    await this.#store.db.transaction(async (sql) => {
      await sql.exec("DELETE FROM notes; DELETE FROM notebooks; DELETE FROM reviews; DELETE FROM meta WHERE key IN ('since', 'synced', 'last', 'searched') OR key LIKE 'draft:%' OR key LIKE 'lessons:%'");
    });
    this.#set({ session: null, at: null, error: "" });
    this.#store.changed();
  }
  /** How many notes are only on this phone. */
  async waiting(): Promise<number> {
    return (await this.#store.db.get<{ n: number }>("SELECT count(*) AS n FROM notes WHERE dirty = 1"))!.n;
  }

  /** One at a time; asked for again while running, it goes round once more. */
  run(): Promise<void> {
    if (!this.state.session) return Promise.resolve();
    if (this.#running) { this.#again = true; return this.#running; }
    this.#running = (async () => {
      this.#set({ busy: true });
      try {
        do { this.#again = false; await this.#round(); } while (this.#again);
        const at = Date.now();
        await this.#store.remember("synced", at);
        this.#set({ busy: false, error: "", at });
      } catch (e) {
        const { message, status } = e as Error & { status?: number };
        if (status === 401) { await this.#vault.write(null); this.#set({ session: null }); } // the notes stay here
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
      const body: SyncRequest = { since, notebooks: await read(notebooks), notes: fitting };
      const reply = await this.#post<SyncReply>("/v1/sync", body, token);
      let old = 0;
      await db.transaction(async (sql) => {
        for (const n of reply.notebooks) await take(sql, notebooks, n, body.notebooks.find((x) => x.id === n.id));
        const sent = new Map(body.notes.map((n) => [n.id, n]));
        for (const n of reply.notes) {
          // a server from before notes could have several teachers loses them: this phone keeps its own, to send again
          const mine = n.also ? null : sent.get(n.id);
          if (mine && (mine.also?.length || mine.notebookId !== n.notebookId) && mine.body === n.body && mine.deleted === n.deleted) {
            old++;
            await sql.run("UPDATE notes SET rev = ? WHERE id = ?", n.rev, n.id);
          } else await take(sql, notes, n, mine ?? sent.get(n.id));
        }
        await this.#store.remember("since", reply.rev, sql);
      });
      if (reply.notebooks.length || reply.notes.length) this.#store.changed();
      more = reply.more || !old && (waiting.length === BATCH || fitting.length < waiting.length || body.notebooks.length === BATCH);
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
