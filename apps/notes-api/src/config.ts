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
  /** The OAuth client of the Google Cloud project; without both nobody can sign in. */
  googleId: env("GOOGLE_ID", ""),
  googleSecret: env("GOOGLE_SECRET", ""),
  /** Signing in may also lead back to Expo Go and to a browser on this computer. Off once the app is in the stores. */
  testing: env("TESTING", "false") === "true",
  /** So many people have their notes kept here, those who joined first; everyone else's stay on the phone. */
  places: int("PLACES", 10),
  /** And so much each, in MB of notes that are not deleted: places x this must stay well below the database's limit. */
  placeSize: int("PLACE_SIZE", 50),
  logLevel: env("LOG_LEVEL", "info"),
};
export type Config = typeof config;
