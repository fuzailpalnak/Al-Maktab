/** Creates the notes' own database and user if they are missing (needs ALMAKTAB_NOTES_ADMIN_URL), then migrates. */
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { config } from "./config.ts";

async function create(adminUrl: string): Promise<void> {
  const own = new URL(config.databaseUrl), user = decodeURIComponent(own.username), name = own.pathname.slice(1);
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    const role = pg.escapeIdentifier(user), password = pg.escapeLiteral(decodeURIComponent(own.password));
    const known = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [user]);
    await admin.query(`${known.rowCount ? "ALTER" : "CREATE"} ROLE ${role} LOGIN PASSWORD ${password}`);
    await admin.query(`GRANT ${role} TO CURRENT_USER`); // a hosted admin is no superuser: only a member may give the role a database
    if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount) {
      await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(name)} OWNER ${role}`);
      await admin.query(`REVOKE CONNECT ON DATABASE ${pg.escapeIdentifier(name)} FROM PUBLIC`);
    }
  } finally {
    await admin.end();
  }
}

export async function migrate(databaseUrl: string): Promise<string[]> {
  const db = new pg.Client({ connectionString: databaseUrl }), folder = new URL("./migrations/", import.meta.url);
  await db.connect();
  const applied: string[] = [];
  try {
    await db.query("SELECT pg_advisory_lock(727100)");
    await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())");
    const done = new Set((await db.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const name of (await readdir(folder)).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      const source = await readFile(new URL(name, folder), "utf8");
      await db.query("BEGIN");
      await db.query(source);
      await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
      await db.query("COMMIT");
      applied.push(name);
    }
  } finally {
    await db.end();
  }
  return applied;
}

if (import.meta.main) {
  const admin = process.env["ALMAKTAB_NOTES_ADMIN_URL"];
  if (admin) await create(admin);
  console.log("applied:", (await migrate(config.databaseUrl)).join(", ") || "nothing (up to date)");
}
