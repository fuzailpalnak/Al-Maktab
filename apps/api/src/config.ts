import { resolve } from "node:path";

const env = (name: string, fallback: string) => process.env[`ALMAKTAB_API_${name}`] || fallback;

function int(name: string, fallback: number): number {
  const value = Number(env(name, String(fallback)));
  if (!Number.isInteger(value) || value < 0) throw new Error(`ALMAKTAB_API_${name} must be a whole number`);
  return value;
}

/** Settings from ALMAKTAB_API_* variables; the defaults suit `npm run api` next to `docker compose up`. */
export const config = {
  host: env("HOST", "127.0.0.1"),
  port: int("PORT", 4000),
  /** The read-only role: this service never writes. */
  databaseUrl: env("DATABASE_URL", "postgresql://almaktab_reader:almaktab_reader@localhost:5433/almaktab"),
  dbPoolMax: int("DB_POOL_MAX", 10),
  dbStatementTimeoutMs: int("DB_STATEMENT_TIMEOUT_MS", 5000),
  /** Folder that local source files are relative to (the extractor's ALMAKTAB_LOCAL_ROOT), or "none": the originals are not offered. */
  filesRoot: env("FILES_ROOT", "") === "none" ? null : resolve(env("FILES_ROOT", resolve(import.meta.dirname, "../../../data"))),
  /** The description of the API for people, at /docs. */
  docs: env("DOCS", "true") === "true",
  /** Comma-separated origins allowed to call the API from a browser. */
  corsOrigins: env("CORS_ORIGINS", "").split(",").map((s) => s.trim()).filter(Boolean),
  logLevel: env("LOG_LEVEL", "info"),
};
export type Config = typeof config;
