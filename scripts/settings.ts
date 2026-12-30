/** .env.live: what the live databases and hosts are reached with. Never in git. */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

export const root = resolve(import.meta.dirname, "..");
const file = resolve(root, process.env["LIVE_ENV_FILE"] ?? ".env.live");

/** What the notes backend is given, wherever it runs. TESTING lets Expo Go sign in: take it out when the app is in the stores. */
export const NOTES_SECRETS = ["ALMAKTAB_NOTES_DATABASE_URL", "ALMAKTAB_NOTES_GOOGLE_ID", "ALMAKTAB_NOTES_GOOGLE_SECRET"];
export const NOTES_SETTINGS = { ALMAKTAB_NOTES_TESTING: "true" };

/** Its message is all there is to say: no stack. */
export class Stop extends Error {}
export const settings: Record<string, string | undefined> = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
export function need(name: string): string {
  const value = settings[name];
  if (!value) throw new Stop(`${name} is empty in ${file}`);
  return value;
}
export function remember(name: string, value: string): void {
  const text = readFileSync(file, "utf8"), line = `${name}=${value}`;
  const known = new RegExp(`^${name}=.*$`, "m");
  writeFileSync(file, known.test(text) ? text.replace(known, () => line) : `${text.trimEnd()}\n${line}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  settings[name] = value;
}
