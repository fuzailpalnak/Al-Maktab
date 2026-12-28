const env = (name: string, fallback: string) => process.env[`ALMAKTAB_NOTES_${name}`] || fallback;
function int(name: string, fallback: number): number {
  const value = Number(env(name, String(fallback)));
  if (!Number.isInteger(value) || value < 0) throw new Error(`ALMAKTAB_NOTES_${name} must be a whole number`);
  return value;
}

/** Settings from ALMAKTAB_NOTES_* variables; the defaults suit `docker compose up`. */
export const config = {
  host: env("HOST", "127.0.0.1"),
  port: int("PORT", 4100),
  /** The notes have a database and a user of their own: the library's readers cannot reach them. */
  databaseUrl: env("DATABASE_URL", "postgresql://almaktab_notes:almaktab_notes@localhost:5433/almaktab_notes"),
  dbPoolMax: int("DB_POOL_MAX", 10),
  corsOrigins: env("CORS_ORIGINS", "").split(",").map((s) => s.trim()).filter(Boolean),
  /** How many proxies stand in front, so that the limit on sign-in attempts counts people and not the proxy.
   *  A number and not "all": what comes before our own proxy's entry is written by the visitor. */
  trustProxy: int("TRUST_PROXY", 0),
  signInsPerMinute: int("SIGN_INS_PER_MINUTE", 10),
  logLevel: env("LOG_LEVEL", "info"),
};
export type Config = typeof config;
