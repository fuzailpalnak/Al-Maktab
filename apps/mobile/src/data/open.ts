import { randomUUID } from "expo-crypto";
import * as SQLite from "expo-sqlite";
import { Platform } from "react-native";
import { migrate, withLock } from "./sql.ts";
import { Store } from "./store.ts";

/** In a browser the page before this one, left a moment ago to sign in, may still hold the file: then it is tried again. */
async function open(tries = Platform.OS === "web" ? 10 : 1): Promise<SQLite.SQLiteDatabase> {
  try {
    const db = await SQLite.openDatabaseAsync("almaktab.db");
    await db.execAsync("PRAGMA journal_mode = WAL");
    return db;
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((done) => setTimeout(done, 300));
    return open(tries - 1);
  }
}

/** The app's own database on this phone. */
export async function openStore(): Promise<Store> {
  const db = await open();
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
