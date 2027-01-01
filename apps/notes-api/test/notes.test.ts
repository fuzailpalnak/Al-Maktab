/** The server and the app's own sync against each other, over a real database that is made for this run. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { createHash } from "node:crypto";
import type { Session, SignIn, SyncReply } from "@almaktab/contracts";
import pg from "pg";
import { Sync, type Post } from "../../mobile/src/data/sync.ts";
import { after as next } from "../../mobile/src/study/schedule.ts";
import { book, freshStore, unit } from "../../mobile/test/helpers.ts";
import { buildApp } from "../src/app.ts";
import { config } from "../src/config.ts";
import type { Google } from "../src/google.ts";
import { migrate } from "../src/setup.ts";

const admin = new pg.Client({ connectionString: process.env["ALMAKTAB_NOTES_ADMIN_URL"] ?? "postgresql://almaktab:almaktab@localhost:5433/almaktab" });
await admin.connect();
const name = `almaktab_notes_test_${process.pid}`;
await admin.query(`CREATE DATABASE ${name}`);
const url = new URL("postgresql://almaktab:almaktab@localhost:5433/");
url.pathname = name;
await migrate(url.href);
/** In Google's place: the code that comes back says itself who it was. */
const google: Google = { page: (state) => `https://google.test/?${new URLSearchParams({ state })}`, person: async (code) => JSON.parse(code) };
const settings = { ...config, databaseUrl: url.href, logLevel: "silent", signInsPerMinute: 1000, places: 1000, testing: false };
const app = await buildApp(settings, google);
after(async () => {
  await app.close();
  await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await admin.end();
});

const post: Post = async (path, body, token) => {
  const reply = await app.inject({ method: "POST", url: path, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (reply.statusCode >= 400) throw Object.assign(new Error(reply.json().message), { status: reply.statusCode });
  return reply.json();
};
let people = 0;
type Who = { google: string; email: string; name: string };
const person = (): Who => ({ google: `g${++people}`, email: `student${people}@example.test`, name: `Student ${people}` });
/** What the phone's browser does: to Google, and back to the app with a ticket. */
async function proofOf(who: Who, on = app, back = "almaktab://account"): Promise<SignIn> {
  const verifier = randomUUID() + randomUUID(), challenge = createHash("sha256").update(verifier).digest("hex");
  const start = await on.inject({ url: "/v1/google/start", query: { challenge, back } });
  assert.equal(start.statusCode, 302, start.body);
  const done = await on.inject({ url: "/v1/google/done", query: { state: new URL(start.headers.location as string).searchParams.get("state")!, code: JSON.stringify(who) } });
  assert.ok((done.headers.location as string).startsWith(`${back}?ticket=`));
  return { ticket: new URL(done.headers.location as string).searchParams.get("ticket")!, verifier };
}
async function phone(send: Post = post) {
  const store = await freshStore();
  let session: Session | null = null;
  const real = new (store.constructor as typeof import("../../mobile/src/data/store.ts").Store)(store.db, randomUUID);
  await real.saveBook(book(5, unit("t:1", "نص الحديث")));
  const sync = new Sync(real, send, { read: async () => session, write: async (s) => { session = s; } });
  await sync.open();
  return { store: real, sync };
}
const write = async (p: Awaited<ReturnType<typeof phone>>, notebookId: string, body: string) =>
  p.store.addNote({ notebooks: [notebookId], target: "t:1", from: 0, to: 0, quote: "نص", heading: "h", body });
const bodies = async (p: Awaited<ReturnType<typeof phone>>) => (await p.store.notesForBook(5)).map((n) => n.body).sort();

test("notes written before signing in reach the second phone, and its changes come back", async () => {
  const who = person(), a = await phone(), b = await phone();
  const nb = await a.store.start(5, "Professor X");
  const id = await write(a, nb, "one");
  await a.sync.signIn(await proofOf(who));
  assert.equal(await a.sync.waiting(), 0);
  await b.sync.signIn(await proofOf(who));
  assert.deepEqual(await bodies(b), ["one"]);
  assert.equal((await b.store.notedTexts("نص")).length, 1, "it can be found there");
  await b.store.editNote(id, "one, better");
  await b.sync.run(); await a.sync.run();
  assert.deepEqual(await bodies(a), ["one, better"]);
  await a.store.setDeleted(id, true);
  await a.sync.run(); await b.sync.run();
  assert.deepEqual(await bodies(b), []);
});

test("a note changed on two phones keeps both versions, on both", async () => {
  const who = person(), a = await phone(), b = await phone();
  const id = await write(a, await a.store.start(5, "X"), "first");
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  await a.store.editNote(id, "from a"); await b.store.editNote(id, "from b");
  await a.sync.run(); await b.sync.run(); await a.sync.run(); await b.sync.run();
  assert.deepEqual(await bodies(a), ["from a", "from b"]);
  assert.deepEqual(await bodies(b), ["from a", "from b"]);
  assert.equal(await b.sync.waiting(), 0);
});

test("an edit wins over a deletion made without knowing of it, whichever comes first", async () => {
  for (const deleterFirst of [true, false]) {
    const who = person(), a = await phone(), b = await phone();
    const id = await write(a, await a.store.start(5, "X"), "first");
    await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
    await a.store.setDeleted(id, true); await b.store.editNote(id, "kept");
    for (const p of deleterFirst ? [a, b, a] : [b, a, b]) await p.sync.run();
    assert.deepEqual(await bodies(a), ["kept"]); assert.deepEqual(await bodies(b), ["kept"]);
  }
});

test("an answer that gets lost does no harm, and a note edited meanwhile is not undone", async () => {
  let lose = false, meanwhile: (() => Promise<void>) | null = null;
  const flaky: Post = async (path, body, token) => {
    const reply = await post(path, body, token);
    if (path === "/v1/sync") { const m = meanwhile; meanwhile = null; await m?.(); }
    if (lose && path === "/v1/sync") { lose = false; throw new Error("no connection"); }
    return reply as never;
  };
  const a = await phone(flaky), who = person();
  await a.sync.signIn(await proofOf(who));
  const id = await write(a, await a.store.start(5, "X"), "first");
  lose = true;
  await a.sync.run();
  assert.equal(a.sync.state.error, "no connection");
  await a.sync.run();
  assert.deepEqual([await bodies(a), await a.sync.waiting()], [["first"], 0]);
  await a.store.editNote(id, "second");
  meanwhile = () => a.store.editNote(id, "third");
  await a.sync.run();
  assert.deepEqual(await bodies(a), ["third"]);
  await a.sync.run();
  const b = await phone();
  await b.sync.signIn(await proofOf(who));
  assert.deepEqual(await bodies(b), ["third"], "no copies were made of one person's own changes");
});

const under = async (p: Awaited<ReturnType<typeof phone>>) => (await p.store.notesIn(5)).map((n) => [n.body, ...n.teachers]);

test("a note under several teachers reaches the other phone, and whom both phones added is kept", async () => {
  const who = person(), a = await phone(), b = await phone();
  const x = await a.store.start(5, "X"), id = await write(a, x, "one");
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  const y = await a.store.start(5, "Y"), z = await b.store.start(5, "Z");
  await a.store.setNotebooks(id, [x, y]); await b.store.setNotebooks(id, [x, z]);
  await a.sync.run(); await b.sync.run(); await a.sync.run(); await b.sync.run();
  assert.deepEqual(await under(a), [["one", "X", "Y", "Z"]]); assert.deepEqual(await under(b), [["one", "X", "Y", "Z"]], "one note, not two");
  await a.store.setNotebooks(id, [y]);
  await a.sync.run(); await b.sync.run();
  assert.deepEqual(await under(b), [["one", "Y"]], "a changed teacher too");
  assert.equal(await a.sync.waiting() + await b.sync.waiting(), 0);
});

test("an older app, and an older server, take no teacher away", async () => {
  const who = person(), a = await phone(), x = await a.store.start(5, "X"), y = await a.store.start(5, "Y"), id = await write(a, x, "one");
  await a.store.setNotebooks(id, [x, y]);
  await a.sync.signIn(await proofOf(who));
  const token = a.sync.state.session!.token, { also: _, ...note } = (await post<SyncReply>("/v1/sync", { since: 0, notebooks: [], notes: [] }, token)).notes[0]!;
  await post("/v1/sync", { since: 0, notebooks: [], notes: [{ ...note, body: "edited in the older app", updatedAt: note.updatedAt + 1 }] }, token);
  await a.sync.run();
  assert.deepEqual(await under(a), [["edited in the older app", "X", "Y"]]);

  let older = true;
  const c = await phone(async (path, body, token) => {
    if (!older || path !== "/v1/sync") return post(path, body, token);
    const plain = (r: { notes: object[] }) => ({ ...r, notes: r.notes.map((n) => { const { also: _, ...rest } = n as { also?: string[] }; return rest; }) });
    return plain(await post<SyncReply>(path, plain(body as SyncReply), token)) as never;
  });
  const p = await c.store.start(5, "P"), q = await c.store.start(5, "Q");
  for (let i = 0; i < 210; i++) await c.store.setNotebooks(await write(c, p, `shared ${i}`), [p, q]);
  await c.sync.signIn(await proofOf(person()));
  assert.ok((await c.store.notesIn(5)).every((n) => n.teachers.length === 2));
  assert.ok(await c.sync.waiting() >= 200, "said to be waiting, as they are");
  older = false;
  await c.sync.run();
  assert.equal(await c.sync.waiting(), 0);
  const reply = await post<SyncReply>("/v1/sync", { since: 0, notebooks: [], notes: [] }, c.sync.state.session!.token);
  assert.ok(reply.notes.every((n) => n.also!.length === 1), "sent once the server can keep them");
});

test("more notes than one batch arrive whole", async () => {
  const who = person(), a = await phone(), b = await phone();
  const nb = await a.store.start(5, "X");
  for (let i = 0; i < 530; i++) await write(a, nb, `note ${i}`);
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  assert.equal((await bodies(b)).length, 530);
});

test("nobody reads another person's notes, even with the same ids", async () => {
  const a = await phone(), b = await phone();
  await write(a, await a.store.start(5, "X"), "secret");
  await a.sync.signIn(await proofOf(person())); await b.sync.signIn(await proofOf(person()));
  assert.deepEqual(await bodies(b), []);
  const [note] = (await post<SyncReply>("/v1/sync", { since: 0, notebooks: [], notes: [] }, a.sync.state.session!.token)).notes;
  await post("/v1/sync", { since: 0, notebooks: [], notes: [{ ...note!, body: "overwritten" }] }, b.sync.state.session!.token);
  await a.sync.run();
  assert.deepEqual(await bodies(a), ["secret"]);
  await assert.rejects(post("/v1/sync", { since: 0, notebooks: [], notes: [] }), { status: 401 });
  await assert.rejects(post("/v1/sync", { since: 0, notebooks: [], notes: [] }, "x".repeat(43)), { status: 401 });
});

test("signing out leaves nothing on the phone, but only once all is backed up", async () => {
  let down = false;
  const a = await phone(async (path, body, token) => { if (down) throw new Error("no connection"); return post(path, body, token); }), who = person();
  await a.sync.signIn(await proofOf(who));
  await write(a, await a.store.start(5, "X"), "kept safe");
  down = true;
  await assert.rejects(a.sync.signOut(), /not backed up/);
  assert.deepEqual(await bodies(a), ["kept safe"]);
  down = false;
  await a.sync.signOut();
  assert.deepEqual(await bodies(a), []);
  await a.sync.signIn(await proofOf(who));
  assert.deepEqual(await bodies(a), ["kept safe"]);
});

test("an account is one Google person, and is deleted for good", async () => {
  const who = person(), a = await phone();
  await write(a, await a.store.start(5, "X"), "mine");
  await a.sync.signIn(await proofOf(who));
  const old = a.sync.state.session!, again = await post<Session>("/v1/session", await proofOf({ ...who, email: "new@example.test" }));
  assert.deepEqual([again.userId, again.email], [old.userId, "new@example.test"], "a changed email is still the same person");
  await a.sync.deleteAccount();
  assert.deepEqual([await bodies(a), a.sync.state.owner], [["mine"], null], "what is on the phone stays");
  await assert.rejects(post("/v1/sync", { since: 0, notebooks: [], notes: [] }, again.token), { status: 401 });
  await a.sync.signIn(await proofOf(who));
  const reply = await post<SyncReply>("/v1/sync", { since: 0, notebooks: [], notes: [] }, a.sync.state.session!.token);
  assert.equal(reply.notes.length, 1, "a new account gets all of it again");
});

test("a sign-in only works for the app that began it", async () => {
  const proof = await proofOf(person()), other = await proofOf(person()), start = (back: string, on = app) => on.inject({ url: "/v1/google/start", query: { challenge: "0".repeat(64), back } });
  await assert.rejects(post("/v1/session", { ...proof, verifier: other.verifier }), { status: 401 });
  await assert.rejects(post("/v1/session", { ...proof, ticket: `${proof.ticket.slice(0, -4)}AAAA` }), { status: 401 });
  const state = new URL((await start("almaktab://account")).headers.location as string).searchParams.get("state")!;
  await assert.rejects(post("/v1/session", { ...proof, ticket: state }), { status: 401 });
  const cancelled = await app.inject({ url: "/v1/google/done", query: { state, error: "access_denied" } });
  assert.equal(cancelled.headers.location, "almaktab://account?problem=");
  assert.equal((await app.inject({ url: "/v1/google/done", query: { state: "x", code: "{}" } })).statusCode, 400);
  const testing = await buildApp({ ...settings, testing: true }, google), nobody = await buildApp(settings, null);
  const home = ["http://localhost:8081/account", "exp://192.168.1.20:8081/--/account"], away = ["https://evil.test/account", "exp://evil.test:80/--/account", "exp://192.168.1.20.evil.test:80/--/account", "almaktab://account.evil"];
  for (const back of home) assert.deepEqual([(await start(back)).statusCode, (await start(back, testing)).statusCode], [400, 302], back);
  for (const back of away) assert.equal((await start(back, testing)).statusCode, 400, back);
  assert.match((await start("almaktab://account", nobody)).headers.location as string, /^almaktab:\/\/account\?problem=/);
  await testing.close(); await nobody.close();
});

test("the first to join get the places, also when many come at once; everyone else's notes stay on the phone", async () => {
  const count = async () => Number((await admin2.query("SELECT count(*) AS n FROM users")).rows[0].n);
  const admin2 = new pg.Client({ connectionString: url.href });
  await admin2.connect();
  await admin2.query("DELETE FROM users");
  const few = await buildApp({ ...settings, places: 3 }, google);
  const send: Post = async (path, body, token) => {
    const reply = await few.inject({ method: "POST", url: path, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (reply.statusCode >= 400) throw Object.assign(new Error(reply.json().message), { status: reply.statusCode });
    return reply.json();
  };
  const all = await Promise.all(Array.from({ length: 8 }, async () => send<Session>("/v1/session", await proofOf(person(), few))));
  assert.equal(await count(), 8);
  const inOrder = [...all].sort((x, y) => Number(x.userId) - Number(y.userId));
  for (const s of inOrder) s.cloud = (await send<{ cloud: boolean }>("/v1/me", {}, s.token)).cloud;
  assert.deepEqual(inOrder.map((s) => s.cloud), [true, true, true, false, false, false, false, false]);

  const who = person(), late = await phone(send), id = await write(late, await late.store.start(5, "X"), "only here");
  await late.sync.signIn(await proofOf(who, few));
  assert.deepEqual([late.sync.state.session!.cloud, late.sync.state.error, await late.sync.waiting()], [false, "", 1]);
  await assert.rejects(send("/v1/sync", { since: 0, notebooks: [], notes: [] }, late.sync.state.session!.token), { status: 403 });
  await assert.rejects(late.sync.signOut(), /not backed up/);
  assert.deepEqual(await bodies(late), ["only here"]);

  // two places come free: they go to those who waited longest, not to who asks first
  for (const s of inOrder.slice(0, 2)) await send("/v1/account/delete", {}, s.token);
  await late.sync.follow(true);
  assert.equal(late.sync.state.session!.cloud, false);
  assert.equal((await send<{ cloud: boolean }>("/v1/me", {}, inOrder[3]!.token)).cloud, true);
  // more places: what waited on the phone goes up by itself
  await few.close();
  const more = await buildApp({ ...settings, places: 100 }, google);
  const token = late.sync.state.session!.token;
  assert.equal((await more.inject({ method: "POST", url: "/v1/me", payload: {}, headers: { authorization: `Bearer ${token}` } })).json().cloud, true);
  await more.close();
  const now = await phone(), proof = await proofOf(who);
  await now.sync.signIn(proof);
  assert.deepEqual(await bodies(now), [], "nothing went up before there was a place");
  await post("/v1/sync", { since: 0, notebooks: [], notes: [{ ...(await late.store.db.get<object>("SELECT id, rev, updated_at AS updatedAt, notebook_id AS notebookId, book_id AS bookId, target, word_from AS \"from\", word_to AS \"to\", quote, heading, body, created_at AS createdAt FROM notes WHERE id = ?", id))!, deleted: false }] }, token);
  await admin2.end();
});

test("a phone without a place starts to back up when it gets one, and stops when it is taken", async () => {
  let cloud = false;
  const a = await phone(async (path, body, token) => {
    const reply = await post<{ cloud: boolean }>(path, body, token);
    if (path === "/v1/sync" && !cloud) throw Object.assign(new Error("only here"), { status: 403 });
    return (path === "/v1/session" || path === "/v1/me" ? { ...reply, cloud } : reply) as never;
  });
  const who = person();
  await a.sync.signIn(await proofOf(who));
  await write(a, await a.store.start(5, "X"), "waited");
  await a.sync.follow(true);
  assert.equal(await a.sync.waiting(), 1);
  cloud = true;
  await a.sync.follow();
  assert.equal(await a.sync.waiting(), 1, "asked only once a day");
  await a.sync.follow(true);
  assert.equal(await a.sync.waiting(), 0);
  cloud = false;
  await a.sync.run();
  assert.deepEqual([a.sync.state.session!.cloud, await bodies(a)], [false, ["waited"]]);
});

test("another account cannot take in the notes that are on a phone", async () => {
  const a = await phone(), who = person();
  await write(a, await a.store.start(5, "X"), "mine");
  await a.sync.signIn(await proofOf(who));
  await post("/v1/session/end", {}, a.sync.state.session!.token);
  await a.sync.run();
  assert.deepEqual([a.sync.state.session, a.sync.state.owner!.email], [null, who.email], "the session is over, the notes are still theirs");
  await assert.rejects(a.sync.signIn(await proofOf(person())), new RegExp(`belong to ${who.email}`));
  await a.sync.signIn(await proofOf(who));
  assert.deepEqual([await bodies(a), await a.sync.waiting()], [["mine"], 0]);
});

test("a backup has a limit, and deleting makes room again", async () => {
  const small = await buildApp({ ...settings, placeSize: 1 }, google);
  const a = await phone(async (path, body, token) => {
    const reply = await small.inject({ method: "POST", url: path, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (reply.statusCode >= 400) throw Object.assign(new Error(reply.json().message), { status: reply.statusCode });
    return reply.json();
  });
  await a.sync.signIn(await proofOf(person(), small));
  const nb = await a.store.start(5, "X"), big = () => Array.from({ length: 1250 }, () => randomUUID()).join(" ").slice(0, 45_000), ids: string[] = [];
  for (let i = 0; !a.sync.state.error && i < 60; i++) { ids.push(await write(a, nb, big())); await a.sync.run(); }
  assert.match(a.sync.state.error, /backup is full/);
  assert.ok(ids.length > 20, `${ids.length} notes of 45 kB went into 1 MB`);
  assert.equal(await a.sync.waiting(), 1);
  await a.store.setDeleted(ids[0]!, true); await a.store.setDeleted(ids[1]!, true);
  await a.sync.run();
  assert.deepEqual([a.sync.state.error, await a.sync.waiting()], ["", 0]);
  await small.close();
});

test("a deleted note loses its words after a month, not its mark; an edit from a phone that was away brings it back whole", async () => {
  const who = person(), a = await phone(), b = await phone(), db = new pg.Client({ connectionString: url.href });
  await db.connect();
  const nb = await a.store.start(5, "X"), id = await write(a, nb, "old words");
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  const row = async () => (await db.query("SELECT deleted, quote, body FROM notes WHERE id = $1", [id])).rows[0];
  await a.store.setDeleted(id, true); await a.sync.run();
  await write(a, nb, "another"); await a.sync.run();
  assert.deepEqual(await row(), { deleted: true, quote: "نص", body: "old words" });
  await db.query("UPDATE notes SET updated_at = $2 WHERE id = $1", [id, Date.now() - 31 * 86_400_000]);
  await write(a, nb, "a third"); await a.sync.run();
  assert.deepEqual(await row(), { deleted: true, quote: "", body: "" });
  await b.store.editNote(id, "kept after all"); await b.sync.run();
  assert.deepEqual(await row(), { deleted: false, quote: "نص", body: "kept after all" });
  await db.end();
});

test("deleting a book's notes takes their words off the server at once, and off the other phone", async () => {
  const who = person(), a = await phone(), b = await phone(), db = new pg.Client({ connectionString: url.href });
  await db.connect();
  const nb = await a.store.start(5, "X"), one = await write(a, nb, "one"), two = await write(a, nb, "two"), before = await write(a, nb, "deleted before");
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  await a.store.setDeleted(before, true); await a.sync.run();
  await a.store.deleteNotesIn(5); await a.sync.run(); await b.sync.run();
  const { rows } = await db.query("SELECT DISTINCT deleted, quote || heading || body AS words FROM notes WHERE id = ANY($1)", [[one, two, before]]);
  assert.deepEqual(rows, [{ deleted: true, words: "" }]);
  assert.deepEqual([await bodies(a), await bodies(b), await a.sync.waiting()], [[], [], 0]);
  assert.deepEqual((await b.store.db.all<{ body: string }>("SELECT body FROM notes")).map((n) => n.body), ["", "", ""]);
  await db.end();
});

test("sign-ins are limited", async () => {
  const strict = await buildApp({ ...settings, signInsPerMinute: 2 }, google);
  const codes: number[] = [];
  for (let i = 0; i < 3; i++) codes.push((await strict.inject({ method: "POST", url: "/v1/session", payload: { ticket: "x", verifier: "y".repeat(50) } })).statusCode);
  await strict.close();
  assert.deepEqual(codes, [401, 401, 429]);
});

test("very long notes travel in messages a host accepts, and none is missed", async () => {
  let largest = 0;
  const weighed: Post = async <T>(path: string, body: unknown, token?: string) => {
    const reply = await post<T>(path, body, token);
    for (const x of [body, reply]) largest = Math.max(largest, Buffer.byteLength(JSON.stringify(x)));
    return reply;
  };
  const who = person(), a = await phone(weighed), b = await phone(weighed), nb = await a.store.start(5, "X");
  const long = Array.from({ length: 60 }, (_, i) => `${i} ${"نص ".repeat(30_000)}`.slice(0, 90_000)); // some 10 MB
  for (const body of long) await write(a, nb, body);
  await a.sync.signIn(await proofOf(who));
  assert.equal(a.sync.state.error, "");
  assert.equal(await a.sync.waiting(), 0);
  await b.sync.signIn(await proofOf(who));
  assert.equal(b.sync.state.error, "");
  assert.deepEqual(await bodies(b), [...long].sort());
  assert.ok(largest < 4_500_000, `the largest message had ${largest} bytes`);
});

test("answers about two texts reach the other phone, the later one stands, and one can be taken back", async () => {
  const who = person(), a = await phone(), b = await phone(), of = async (p: Awaited<ReturnType<typeof phone>>) => (await p.store.db.all<object>("SELECT a, b, same, dirty FROM answers ORDER BY a, b")).map((r) => ({ ...r }));
  await a.store.answer("t:2", "p:9:1:x", true);
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  assert.deepEqual([await a.sync.unsent(), (await b.store.linksOf("t:2")).map((l) => [l.key, l.own])], [false, [["p:9:1:x", true]]]);
  await a.store.answer("t:2", "p:9:1:x", false); await new Promise((r) => setTimeout(r, 5)); await b.store.answer("t:2", "p:9:1:x", null);
  await b.sync.run(); await a.sync.run(); await b.sync.run();
  assert.deepEqual([await of(a), await of(b)], Array(2).fill([{ a: "p:9:1:x", b: "t:2", same: null, dirty: 0 }]), "b was later, though a sent last");
  for (let i = 0; i < 450; i++) await a.store.answer(`t:${i}`, "x:1", i % 2 === 0);
  await a.sync.run(); await b.sync.run();
  assert.deepEqual([(await of(a)).length, await a.sync.unsent()], [451, false]);
  assert.deepEqual(await of(b), await of(a), "more than one batch");
  await a.sync.signOut();
  assert.equal((await of(a)).length, 0);
});

test("answers wait for a server that does not know them, and an app that does not know them hides none from itself later", async () => {
  const who = person();
  let old = true;
  const before: Post = async <T>(path: string, body: unknown, token?: string) => {
    if (!old || path !== "/v1/sync") return post<T>(path, body, token);
    const { answers: _, ...rest } = body as { answers: unknown };
    return post<T>(path, rest, token);
  };
  const a = await phone(before), b = await phone();
  await a.store.answer("t:1", "t:2", true);
  await a.sync.signIn(await proofOf(who));
  assert.deepEqual([a.sync.state.error, await a.sync.unsent()], ["", true]);
  await b.sync.signIn(await proofOf(who)); await b.store.answer("t:3", "t:4", false); await b.sync.run(); await a.sync.run();
  old = false;
  await a.store.db.exec("DELETE FROM meta WHERE key = 'since'"); // as the update of the app does
  await a.sync.run(); await b.sync.run();
  for (const p of [a, b]) assert.equal((await p.store.db.all("SELECT 1 FROM answers WHERE dirty = 0")).length, 2);
});

test("nobody sees another person's answers, and they go with the account", async () => {
  const a = await phone(), b = await phone();
  await a.store.answer("t:1", "t:2", true);
  await a.sync.signIn(await proofOf(person())); await b.sync.signIn(await proofOf(person()));
  assert.deepEqual(await b.store.linksOf("t:1"), []);
  await a.sync.deleteAccount();
  assert.equal(await a.sync.unsent(), true, "as if never sent");
});

test("a book removed on one phone loses its notes on the other, unless one was written there meanwhile", async () => {
  const who = person(), a = await phone(), b = await phone();
  await a.sync.signIn(await proofOf(who));
  const teacher = await a.store.start(5, "Ustadh Bilal");
  await write(a, teacher, "first"); await a.sync.run();
  await b.sync.signIn(await proofOf(who));
  assert.deepEqual(await bodies(b), ["first"]);

  await a.store.removeBook(5); await a.sync.run(); await b.sync.run();
  assert.deepEqual([await bodies(b), (await b.store.teachers(5)).length, await a.store.missing()], [[], 0, []]);

  // once more, and this time the other phone writes before it hears of it
  await a.store.saveBook(book(5, unit("t:1", "نص الحديث")));
  const again = await a.store.start(5, "Ustadh Bilal");
  await write(a, again, "second"); await a.sync.run(); await b.sync.run();
  await write(b, again, "meanwhile");
  await a.store.removeBook(5); await a.sync.run(); await b.sync.run(); await a.sync.run();
  assert.deepEqual(await bodies(b), ["meanwhile"]);
  assert.deepEqual([await bodies(a), await a.store.missing()], [["meanwhile"], [5]], "and the book is fetched again for it");
  assert.deepEqual([a.sync.state.error, b.sync.state.error], ["", ""]);
});

const schedule = async (p: Awaited<ReturnType<typeof phone>>) => (await p.store.db.all<object>("SELECT target, due_day, reps, dirty FROM reviews ORDER BY target")).map((r) => ({ ...r }));
const pause = () => new Promise((r) => setTimeout(r, 5));

test("when a text comes back reaches the other phone, the later answer stands, and one can be taken back", async () => {
  const who = person(), a = await phone(), b = await phone();
  await write(a, await a.store.start(5, "X"), "one");
  const now = Date.now() + 1, knew = next(null, "knew", now), forgot = next(null, "forgot", now);
  await a.store.review("t:1", knew, "knew");
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  assert.deepEqual([(await b.store.toRevise())!.texts, (await b.store.round(null))[0]!.memory, await a.sync.unsent()], [0, knew, false], "to the last digit");
  await a.store.review("t:1", forgot, "forgot"); await pause(); await b.store.review("t:1", null, null);
  await b.sync.run(); await a.sync.run(); await b.sync.run();
  for (const p of [a, b]) { assert.deepEqual(await schedule(p), [{ target: "t:1", due_day: 0, reps: 0, dirty: 0 }]); assert.equal((await p.store.toRevise())!.texts, 1, "new again"); }
  for (let i = 0; i < 450; i++) await a.store.review(`t:${i}`, knew, "knew");
  await a.sync.run(); await b.sync.run();
  assert.equal((await schedule(b)).length, 450, "more than one batch");
  assert.deepEqual(await schedule(b), await schedule(a));
  const c = await phone(); await c.sync.signIn(await proofOf(person()));
  assert.deepEqual(await schedule(c), [], "nobody sees another person's");
  await a.sync.signOut();
  assert.deepEqual([await schedule(a), await a.store.db.all("SELECT 1 FROM review_log")], [[], []]);
});

test("schedules wait for a server that does not know them, without asking it over and over", async () => {
  const who = person();
  let old = true, asked = 0;
  const a = await phone(async <T>(path: string, body: unknown, token?: string) => {
    if (path === "/v1/sync") asked++;
    if (!old || path !== "/v1/sync") return post<T>(path, body, token);
    const { reviews: _, ...rest } = body as { reviews: unknown };
    return post<T>(path, rest, token);
  });
  for (let i = 0; i < 210; i++) await a.store.review(`t:${i}`, next(null, "knew", Date.now()), "knew");
  await a.sync.signIn(await proofOf(who));
  assert.deepEqual([a.sync.state.error, asked, await a.sync.unsent()], ["", 1, false]);
  await write(a, await a.store.start(5, "X"), "still backed up"); await a.sync.run();
  assert.equal(await a.sync.waiting(), 0);
  old = false;
  await a.sync.run();
  const b = await phone(); await b.sync.signIn(await proofOf(who));
  assert.deepEqual([(await schedule(b)).length, await bodies(b)], [210, ["still backed up"]]);
});

const SAID = { kind: "hadith" as const, key: null, words: "الدين يسر" };
const saidOn = async (p: Awaited<ReturnType<typeof phone>>) => (await p.store.notesForBook(5)).map((n) => n.said && [n.said.kind, n.said.key, n.said.words]);
const writeSaid = async (p: Awaited<ReturnType<typeof phone>>, body: string, said: { kind: "quran" | "hadith" | "saying"; key: string | null; words: string }) =>
  p.store.addNote({ notebooks: [await p.store.start(5, "X")], target: "t:1", from: 0, to: 0, quote: "نص", heading: "h", body, said });

test("the text a note is about reaches the other phone, without its words, and can be chosen there", async () => {
  const who = person(), a = await phone(), b = await phone();
  const id = await writeSaid(a, "ease", SAID);
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  assert.deepEqual([await saidOn(b), (await b.store.toChoose()).length], [[["hadith", null, "الدين يسر"]], 1]);
  await b.store.editNote(id, "ease", { ...SAID, key: "w:735:81" }, { key: "w:735:81", name: "صحيح البخاري", author: null, ref: null, text: "SECRET TEXT", around: "" });
  await b.sync.run(); await a.sync.run();
  assert.deepEqual([await saidOn(a), (await a.store.toChoose()).length], [[["hadith", "w:735:81", "الدين يسر"]], 0]);
  assert.deepEqual((await a.store.unknown()).map((u) => ({ ...u })), [{ key: "w:735:81", kind: "hadith", words: "الدين يسر" }], "its text has to be fetched there");
  await writeSaid(a, "taqwa", { kind: "quran", key: "q:64:16", words: "64:16" });
  await a.sync.run(); await b.sync.run(); await b.store.link();
  assert.equal((await b.store.notesMentioning("q:64:16"))[0]!.said!.text!.name, "At-Taghabun 16", "a verse is in the app already");
  const db = new pg.Client({ connectionString: url.href }); await db.connect();
  assert.equal((await db.query("SELECT 1 FROM notes n WHERE n::text LIKE '%SECRET%'")).rowCount, 0, "no text of a book on the server");
  await db.end();
});

test("chosen on one phone while the other one only changed teachers: the choice stays", async () => {
  const who = person(), a = await phone(), b = await phone(), id = await writeSaid(a, "ease", SAID);
  await a.sync.signIn(await proofOf(who)); await b.sync.signIn(await proofOf(who));
  await a.store.setNotebooks(id, [await a.store.start(5, "Y")]);
  await b.store.editNote(id, "ease", { ...SAID, key: "w:735:81" });
  await a.sync.run(); await b.sync.run(); await a.sync.run(); await b.sync.run();
  for (const p of [a, b]) assert.deepEqual(await saidOn(p), [["hadith", "w:735:81", "الدين يسر"]]);
});

test("an older app, and an older server, take no mentioned text away", async () => {
  let old = true;
  const before: Post = async (path, body, token) => {
    const sent = structuredClone(body) as { notes?: { said?: unknown }[] };
    if (old) for (const n of sent.notes ?? []) delete n.said;
    const reply = await post<SyncReply>(path, sent, token);
    if (old) for (const n of reply.notes ?? []) delete n.said;
    return reply as never;
  };
  const who = person(), a = await phone(before), b = await phone();
  const id = await writeSaid(a, "ease", SAID);
  await a.sync.signIn(await proofOf(who));
  assert.deepEqual([await saidOn(a), await a.sync.waiting(), await a.sync.unsent()], [[["hadith", null, "الدين يسر"]], 1, false], "held back, and not asked about over and over");
  old = false;
  await a.sync.run(); await b.sync.signIn(await proofOf(who));
  assert.deepEqual([await a.sync.waiting(), await saidOn(b)], [0, [["hadith", null, "الدين يسر"]]]);
  old = true; // this phone goes back to an app that knows nothing of it, and changes the note
  await a.store.editNote(id, "ease and more"); await a.sync.run();
  await b.sync.run();
  assert.deepEqual([await bodies(b), await saidOn(b)], [["ease and more"], [["hadith", null, "الدين يسر"]]]);
});
