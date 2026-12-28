import { randomUUID } from "expo-crypto";
import * as SQLite from "expo-sqlite";
import { migrate, withLock } from "./sql.ts";
import { Store } from "./store.ts";

/** The app's own database on this phone. */
export async function openStore(): Promise<Store> {
  const db = await SQLite.openDatabaseAsync("almaktab.db");
  await db.execAsync("PRAGMA journal_mode = WAL");
  const locked = withLock({
    exec: (s) => db.execAsync(s),
    run: async (s, ...p) => void (await db.runAsync(s, p)),
    all: (s, ...p) => db.getAllAsync(s, p),
    get: (s, ...p) => db.getFirstAsync(s, p),
  });
  await migrate(locked);
  const store = new Store(locked, randomUUID);
  void store.indexOld().catch((e: unknown) => console.error(e)); // the app need not wait for it
  return store;
}
