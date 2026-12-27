import * as SecureStore from "expo-secure-store";
import { createContext, use, useEffect, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import type { Session } from "@almaktab/contracts";
import { NOTES, request, studyBook } from "./api.ts";
import type { Store } from "./store.ts";
import { Sync, type Post, type Vault } from "./sync.ts";

const KEY = "almaktab.session";
/** The session sits in the phone's keychain; a browser, used only for trying the app out, has none. */
const vaultOf = (store: Store): Vault => (Platform.OS === "web"
  ? { read: () => store.recall<Session>(KEY), write: (s) => store.remember(KEY, s) }
  : {
    read: async () => { const s = await SecureStore.getItemAsync(KEY); return s ? JSON.parse(s) as Session : null; },
    write: (s) => (s ? SecureStore.setItemAsync(KEY, JSON.stringify(s)) : SecureStore.deleteItemAsync(KEY)),
  });
const post: Post = (path, body, token) => request(`${NOTES}${path}`, {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
}, 60);

export const makeSync = (store: Store) => new Sync(store, post, vaultOf(store));
export const SyncContext = createContext<Sync | null>(null);
export function useSync() {
  const sync = use(SyncContext)!;
  return { sync, ...useSyncExternalStore(sync.subscribe, () => sync.state, () => sync.state) };
}

/** Backs up shortly after a change, when the app is opened again, and now and then while it stays open. */
export function useBackup(store: Store | undefined, sync: Sync | undefined): void {
  useEffect(() => {
    if (!store || !sync) return;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const go = () => { if (sync.state.session) void sync.run().then(() => fetchMissing(store)); };
    void sync.open().then(go);
    const changed = store.subscribe(() => {
      clearTimeout(soon);
      soon = setTimeout(() => void sync.waiting().then((n) => { if (n) go(); }), 3000);
    });
    const state = AppState.addEventListener("change", (s) => { if (s === "active") go(); });
    const often = setInterval(go, 5 * 60_000);
    return () => { clearTimeout(soon); clearInterval(often); changed(); state.remove(); };
  }, [store, sync]);
}
/** On a new phone the notes arrive first; the books they were written in follow. */
async function fetchMissing(store: Store): Promise<void> {
  const missing = await store.db.all<{ id: number }>("SELECT DISTINCT book_id AS id FROM notebooks WHERE deleted = 0 AND book_id NOT IN (SELECT id FROM books)");
  for (const { id } of missing) {
    try { await store.saveBook(await studyBook(id)); } catch { return; } // tried again at the next backup
  }
}
