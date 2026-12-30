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

/** Backs up shortly after a change, when the app is opened again, and now and then while it stays open:
 *  seldom, as each time wakes the database, which sleeps after 5 minutes and is free only for so many hours a month. */
export function useBackup(store: Store | undefined, sync: Sync | undefined): void {
  useEffect(() => { if (store) void fetchPlaces(store); }, [store]);
  useEffect(() => {
    if (!store || !sync) return;
    let soon: ReturnType<typeof setTimeout> | undefined;
    const go = () => { if (sync.state.session) void sync.follow().then(() => fetchMissing(store, sync)); };
    void sync.open().then(go);
    const changed = store.subscribe(() => {
      clearTimeout(soon);
      soon = setTimeout(() => void sync.waiting().then((n) => { if (n) go(); else if (sync.state.session) void fetchMissing(store, sync); }), 3000); // signing in brings notes whose books are not here
    });
    const state = AppState.addEventListener("change", (s) => { if (s === "active") go(); });
    const often = setInterval(go, 30 * 60_000);
    return () => { clearTimeout(soon); clearInterval(often); changed(); state.remove(); };
  }, [store, sync]);
}
/** Gets books again that an older app saved without the places of their footnotes. Once each time the app starts, and only if the library has them. */
export async function fetchPlaces(store: Store): Promise<void> {
  for (const id of await store.withoutPlaces()) {
    try {
      const book = await studyBook(id);
      if (!book.sections.some((s) => s.units.some((u) => u.footnotes.some((n) => n.word !== undefined)))) return;
      await store.saveBook(book);
    } catch { return; } // no internet: next time
  }
}
/** On a new phone the notes arrive first; the books they were written in follow. */
async function fetchMissing(store: Store, sync: Sync): Promise<void> {
  if (sync.state.getting) return;
  const ids = await store.missing();
  try {
    for (const [i, id] of ids.entries()) { sync.getting(ids.length - i); await store.saveBook(await studyBook(id)); }
  } catch { /* tried again at the next backup */ } finally { sync.getting(0); }
}
