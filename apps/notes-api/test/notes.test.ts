/** The server and the app's own sync against each other, over a real database that is made for this run. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Session, SyncReply } from "@almaktab/contracts";
import pg from "pg";
import { Sync, type Post } from "../../mobile/src/data/sync.ts";
import { book, freshStore, unit } from "../../mobile/test/helpers.ts";
import { buildApp } from "../src/app.ts";
import { config } from "../src/config.ts";
import { migrate } from "../src/setup.ts";

const admin = new pg.Client({ connectionString: process.env["ALMAKTAB_NOTES_ADMIN_URL"] ?? "postgresql://almaktab:almaktab@localhost:5433/almaktab" });
await admin.connect();
const name = `almaktab_notes_test_${process.pid}`;
await admin.query(`CREATE DATABASE ${name}`);
const url = new URL("postgresql://almaktab:almaktab@localhost:5433/");
url.pathname = name;
await migrate(url.href);
const app = await buildApp({ ...config, databaseUrl: url.href, logLevel: "silent", signInsPerMinute: 1000 });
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
const person = () => ({ email: `student${++people}@example.test`, password: `long enough ${people}` });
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
  await a.sync.signIn(who, true);
  assert.equal(await a.sync.waiting(), 0);
  await b.sync.signIn(who, false);
  assert.deepEqual(await bodies(b), ["one"]);
  assert.equal((await b.store.search("نص")).length, 1, "it can be found there");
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
  await a.sync.signIn(who, true); await b.sync.signIn(who, false);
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
    await a.sync.signIn(who, true); await b.sync.signIn(who, false);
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
  await a.sync.signIn(who, true);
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
  await b.sync.signIn(who, false);
  assert.deepEqual(await bodies(b), ["third"], "no copies were made of one person's own changes");
});

const under = async (p: Awaited<ReturnType<typeof phone>>) => (await p.store.notesIn(5)).map((n) => [n.body, ...n.teachers]);

test("a note under several teachers reaches the other phone, and whom both phones added is kept", async () => {
  const who = person(), a = await phone(), b = await phone();
  const x = await a.store.start(5, "X"), id = await write(a, x, "one");
  await a.sync.signIn(who, true); await b.sync.signIn(who, false);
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
  await a.sync.signIn(who, true);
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
  await c.sync.signIn(person(), true);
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
  await a.sync.signIn(who, true); await b.sync.signIn(who, false);
  assert.equal((await bodies(b)).length, 530);
});

test("nobody reads another person's notes, even with the same ids", async () => {
  const a = await phone(), b = await phone();
  await write(a, await a.store.start(5, "X"), "secret");
  await a.sync.signIn(person(), true); await b.sync.signIn(person(), true);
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
  await a.sync.signIn(who, true);
  await write(a, await a.store.start(5, "X"), "kept safe");
  down = true;
  await assert.rejects(a.sync.signOut(), /not backed up/);
  assert.deepEqual(await bodies(a), ["kept safe"]);
  down = false;
  await a.sync.signOut();
  assert.deepEqual(await bodies(a), []);
  await a.sync.signIn(who, false);
  assert.deepEqual(await bodies(a), ["kept safe"]);
});

test("accounts: wrong passwords, taken emails, deleting for good", async () => {
  const who = person(), a = await phone();
  await write(a, await a.store.start(5, "X"), "mine");
  await a.sync.signIn(who, true);
  await assert.rejects(post("/v1/session", { ...who, password: "not the password" }), { status: 401 });
  await assert.rejects(post("/v1/session", { ...who, email: "nobody@example.test" }), { status: 401 });
  await assert.rejects(post("/v1/account", { ...who, email: who.email.toUpperCase() }), { status: 409 });
  await assert.rejects(post("/v1/account", { email: "x@example.test", password: "short" }), { status: 400 });
  await assert.rejects(a.sync.deleteAccount("not the password"), { status: 401 });
  await a.sync.deleteAccount(who.password);
  assert.deepEqual(await bodies(a), ["mine"], "what is on the phone stays");
  await assert.rejects(post("/v1/session", who), { status: 401 });
});

test("sign-ins are limited", async () => {
  const strict = await buildApp({ ...config, databaseUrl: url.href, logLevel: "silent", signInsPerMinute: 2 });
  const codes: number[] = [];
  for (let i = 0; i < 3; i++) codes.push((await strict.inject({ method: "POST", url: "/v1/session", payload: person() })).statusCode);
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
  await a.sync.signIn(who, true);
  assert.equal(a.sync.state.error, "");
  assert.equal(await a.sync.waiting(), 0);
  await b.sync.signIn(who, false);
  assert.equal(b.sync.state.error, "");
  assert.deepEqual(await bodies(b), [...long].sort());
  assert.ok(largest < 4_500_000, `the largest message had ${largest} bytes`);
});
