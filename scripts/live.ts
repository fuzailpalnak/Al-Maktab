/** The live databases (Neon): `npm run live <command>`. Settings are in .env.live, see .env.live.example. */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { need, remember, root, settings, Stop } from "./settings.ts";

const backups = resolve(root, process.env["LIVE_BACKUPS"] ?? "var/backups/live");
const here = { books: "postgresql://almaktab:almaktab@localhost:5433/almaktab", notes: process.env["LIVE_NOTES_FROM"] ?? "postgresql://almaktab_notes:almaktab_notes@localhost:5433/almaktab_notes" };

/** Straight to the database, not through Neon's pooler (dumps and locks need that), with its certificate checked. */
function direct(source: string, change: { user?: string; password?: string } = {}): string {
  let url: URL;
  try { url = new URL(source.trim()); } catch { throw new Stop("A connection string is not complete: it must begin with postgresql://"); }
  url.hostname = url.hostname.replace(/^([^.]+)-pooler\./, "$1.");
  url.search = ["localhost", "127.0.0.1"].includes(url.hostname) ? "" : "?sslmode=verify-full";
  if (change.user) url.username = change.user;
  if (change.password) url.password = change.password;
  return url.href;
}
const live = {
  owner: () => direct(need("ALMAKTAB_DATABASE_URL")),
  reader: () => direct(need("ALMAKTAB_API_DATABASE_URL")),
  notes: () => direct(need("ALMAKTAB_NOTES_DATABASE_URL")),
};

async function on<T>(url: string, task: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: url, connectionTimeoutMillis: 20_000, application_name: "almaktab-live" });
  await db.connect();
  try { return await task(db); } finally { await db.end(); }
}

/** Runs a program with the connection in its environment, so that no password shows in the list of processes. */
function run(program: string, args: string[], env: Record<string, string> = {}, url?: string, cwd = root): void {
  if (url) {
    const u = new URL(url), part = (s: string) => decodeURIComponent(s);
    Object.assign(env, { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: part(u.username), PGPASSWORD: part(u.password), PGDATABASE: part(u.pathname.slice(1)) },
      u.searchParams.has("sslmode") && { PGSSLMODE: "verify-full", PGSSLROOTCERT: "system" });
  }
  const { status, error } = spawnSync(program, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
  if (error || status !== 0) throw new Stop(`${program} failed${error ? `: ${error.message}` : ""}`);
}

/** Rows and a hash of the content of every table, and where the ids have got to: equal means the same data. */
async function contents(db: pg.Client): Promise<Map<string, string>> {
  await db.query("SET TimeZone = 'UTC'");
  const { rows: tables } = await db.query<{ name: string }>(`SELECT c.relname AS name FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition ORDER BY 1`);
  const found = new Map<string, string>();
  for (const { name } of tables) {
    const { rows } = await db.query<{ n: string; hash: string }>(`SELECT count(*) AS n, coalesce(sum(hashtextextended(t::text, 0)), 0)::text AS hash FROM ${pg.escapeIdentifier(name)} t`);
    found.set(name, `${rows[0]!.n} rows, ${rows[0]!.hash}`);
  }
  const { rows: counters } = await db.query<{ name: string; last: string | null }>("SELECT sequencename AS name, last_value AS last FROM pg_sequences WHERE schemaname = 'public'");
  for (const c of counters) found.set(c.name, `at ${c.last}`);
  return found;
}
const fingerprint = async (all: Map<string, string>): Promise<string> => {
  const text = [...all].sort(([a], [b]) => (a < b ? -1 : 1)).join("\n");
  return Buffer.from(await crypto.subtle.digest("SHA-256", Buffer.from(text))).toString("hex").slice(0, 12);
};
const hasTables = (db: pg.Client) => db.query("SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') LIMIT 1").then((r) => r.rowCount! > 0);

/** Copies a database of this computer: all of it or nothing. Then compares both sides. */
async function copy(from: string, to: string, what: string, only: string[] = []): Promise<void> {
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  const dump = resolve(backups, `.copy-${what}.part`);
  try {
    run("pg_dump", ["-Fc", ...only, "-f", dump], {}, from);
    // Comments belong to extensions, which are Neon's to describe. The owner is whoever restores.
    run("pg_restore", ["--no-owner", "--no-comments", "--single-transaction", "--exit-on-error", "-d", new URL(to).pathname.slice(1), dump], {}, to);
  } finally {
    rmSync(dump, { force: true });
  }
  const [a, b] = await Promise.all([on(from, contents), on(to, contents)]);
  if (only.length) for (const side of [a, b]) side.delete("schema_migrations"); // its own dates
  const wrong = [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));
  if (wrong.length) throw new Stop(`The copy of the ${what} differs in: ${wrong.join(", ")}. Was something being written meanwhile? Do not use it.`);
  console.log(`${what}: copied, and all ${a.size} tables and counters are the same on both sides`);
}

async function setup(): Promise<void> {
  const owner = live.owner(), admin = direct(need("ALMAKTAB_NOTES_ADMIN_URL"));
  if (new URL(owner).host === new URL(admin).host && !process.env["LIVE_ENV_FILE"]) throw new Stop("Both connection strings are of the same Neon project: the notes need one of their own");
  for (const url of [owner, admin]) await on(url, async (db) => {
    const version = Number((await db.query<{ v: string }>("SELECT current_setting('server_version_num') AS v")).rows[0]!.v);
    if (version < 170_000 || version >= 190_000) throw new Stop(`Make the Neon projects with Postgres 18 (one has ${Math.floor(version / 10_000)})`);
  });

  // Passwords are written down before they are used, so a run that is cut off can be repeated.
  if (!settings["ALMAKTAB_READER_PASSWORD"]) remember("ALMAKTAB_READER_PASSWORD", randomBytes(24).toString("base64url"));
  const password = need("ALMAKTAB_READER_PASSWORD");
  remember("ALMAKTAB_API_DATABASE_URL", direct(owner, { user: "almaktab_reader", password }));
  if (!settings["ALMAKTAB_NOTES_DATABASE_URL"]) {
    const url = new URL(direct(admin, { user: "almaktab_notes", password: randomBytes(24).toString("base64url") }));
    url.pathname = "/almaktab_notes";
    remember("ALMAKTAB_NOTES_DATABASE_URL", url.href);
  }

  const booksThere = await on(owner, async (db) => {
    const known = (await db.query("SELECT 1 FROM pg_roles WHERE rolname = 'almaktab_reader'")).rowCount;
    await db.query(`${known ? "ALTER" : "CREATE"} ROLE almaktab_reader LOGIN PASSWORD ${pg.escapeLiteral(password)}`);
    return hasTables(db);
  });
  if (booksThere) console.log("books: already live, left as they are");
  else await copy(here.books, owner, "books");

  run("node", ["apps/notes-api/src/setup.ts"], { ALMAKTAB_NOTES_ADMIN_URL: admin, ALMAKTAB_NOTES_DATABASE_URL: live.notes() });
  const accounts = (url: string) => on(url, async (db) => Number((await db.query("SELECT count(*) AS n FROM users")).rows[0].n));
  if (await accounts(live.notes())) console.log("notes: already live, left as they are");
  else if (await accounts(here.notes)) await copy(here.notes, live.notes(), "notes", ["--data-only", "--exclude-table=schema_migrations"]);
  else console.log("notes: ready, and empty like the ones here");
  await check();
}

async function check(): Promise<void> {
  const size = "SELECT pg_size_pretty(pg_database_size(current_database())) AS size";
  await on(live.reader(), async (db) => {
    const { rows: [r] } = await db.query(`SELECT (SELECT count(*) FROM works) AS books, (SELECT count(*) FROM texts) AS texts, (${size}) AS size`);
    const writes = await db.query("DELETE FROM works WHERE false").then(() => true, (e: { code?: string }) => { if (e.code !== "42501") throw e; return false; });
    if (writes) throw new Stop("The library's login can change the books: it must only read");
    console.log(`books: ${r.books} books, ${r.texts} permanent texts, ${r.size} of 1 GB; the library's login can only read`);
  });
  await on(live.notes(), async (db) => {
    const { rows: [r] } = await db.query(`SELECT (SELECT count(*) FROM users) AS people, (SELECT count(*) FROM notes WHERE NOT deleted) AS notes, (${size}) AS size`);
    console.log(`notes: ${r.people} accounts, ${r.notes} notes, ${r.size} of 1 GB`);
  });
}

/** Who uses the app, those who joined first on top, and how much room each takes. */
async function people(): Promise<void> {
  await on(live.notes(), async (db) => {
    const { rows } = await db.query<{ name: string; email: string; cloud: boolean; joined: string; seen: string; notes: string; size: string }>(`
      SELECT u.name, u.email, u.cloud, u.created_at::date::text AS joined, u.seen_at::date::text AS seen, count(n.id) FILTER (WHERE NOT n.deleted) AS notes, pg_size_pretty(coalesce(sum(pg_column_size(n.*)), 0)) AS size
        FROM users u LEFT JOIN notes n ON n.user_id = u.id GROUP BY u.id ORDER BY u.id`);
    console.table(rows.map((r) => ({ name: r.name, email: r.email, joined: r.joined, "last seen": r.seen, notes: r.cloud ? `${r.notes} in the cloud, ${r.size}` : "on the phone only" })));
    console.log(`${rows.length} people, ${rows.filter((r) => r.cloud).length} with a place in the cloud`);
  });
}

/** One file for each state of a database. Unchanged since the last backup: nothing is transferred. */
async function backup(): Promise<void> {
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  for (const [what, url] of [["notes", live.notes()], ["books", live.owner()]] as const) {
    const mark = await fingerprint(await on(url, contents));
    const last = readdirSync(backups).filter((f) => f.startsWith(`${what}-`) && f.endsWith(".dump")).sort().at(-1);
    if (last?.endsWith(`-${mark}.dump`)) { console.log(`${what}: unchanged since ${last}`); continue; }
    const name = `${what}-${new Date().toISOString().slice(0, 19).replaceAll(":", "")}-${mark}.dump`, part = resolve(backups, `.${name}.part`);
    writeFileSync(part, "", { mode: 0o600 });
    try {
      run("pg_dump", ["-Fc", "-f", part], {}, url);
      const list = spawnSync("pg_restore", ["--list", part], { encoding: "utf8" });
      if (list.status !== 0 || !list.stdout.includes("TABLE DATA")) throw new Stop(`The backup of the ${what} cannot be read`);
      renameSync(part, resolve(backups, name));
    } finally {
      rmSync(part, { force: true });
    }
    console.log(`${what}: saved ${name}`);
  }
}

/** The extractor of this computer, writing to the live books. */
function extractor(args: string[]): void {
  const url = new URL(live.owner());
  if (url.searchParams.has("sslmode")) url.searchParams.set("sslrootcert", "/etc/ssl/certs/ca-certificates.crt"); // its libpq does not know "system"
  run("docker", ["compose", "run", "--rm", "--no-deps", "-e", "ALMAKTAB_DATABASE_URL", "-e", "ALMAKTAB_READER_PASSWORD", "worker", "almaktab", ...args],
    { ALMAKTAB_DATABASE_URL: url.href, ALMAKTAB_READER_PASSWORD: need("ALMAKTAB_READER_PASSWORD") });
}

/** The app on your phone (Expo Go) with the live library and notes instead of this computer's. */
const servers = () => ({ EXPO_PUBLIC_LIBRARY_URL: need("LIVE_LIBRARY_URL"), EXPO_PUBLIC_NOTES_URL: need("LIVE_NOTES_URL") });
const mobile = () => run("npm", ["run", "mobile"], servers());

/** The app as it is now, put on Expo's servers: it opens in Expo Go without this computer, and apps installed from a build take it over. */
const publish = () => run("npx", ["--yes", "eas-cli@28.5.0", "update", "--channel", "preview", "--environment", "preview", "--message", `Published ${new Date().toISOString().slice(0, 16)}`],
  servers(), undefined, resolve(root, "apps/mobile"));

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "setup") await setup();
  else if (command === "check") await check();
  else if (command === "people") await people();
  else if (command === "backup") await backup();
  else if (command === "extractor" && rest.length) extractor(rest);
  else if (command === "mobile") mobile();
  else if (command === "publish") publish();
  else throw new Stop("npm run live setup | check | people | backup | extractor <command> | mobile | publish");
} catch (error) {
  // Database errors are shown by their message only: the full error can carry the connection.
  console.error(error instanceof Error ? error.message || (error as { code?: string }).code : error);
  process.exitCode = 1;
}
