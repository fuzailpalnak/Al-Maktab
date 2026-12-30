import { createContext, use, useEffect, useState, useSyncExternalStore, type DependencyList } from "react";
import type { Getting, Shamela } from "./shamela.ts";
import type { Store } from "./store.ts";

export const StoreContext = createContext<Store | null>(null);
export const useStore = () => use(StoreContext)!;

export const ShamelaContext = createContext<Shamela | null>(null);
export const useShamela = () => use(ShamelaContext)!;
/** How far a book is that is being fetched whole; null when none is. */
export function useGetting(bookId: number): Getting | null {
  const shamela = useShamela();
  return useSyncExternalStore(shamela.subscribe, () => shamela.getting(bookId), () => null);
}

/** What `read` finds in the store, read again after every change. undefined until the first answer. */
export function useStored<T>(read: (store: Store) => Promise<T>, deps: DependencyList): T | undefined {
  const store = useStore();
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let current = 0, live = true;
    const load = () => {
      const mine = ++current;
      read(store).then((v) => { if (live && mine === current) setValue(() => v); }, (e: unknown) => console.error(e));
    };
    load();
    const stop = store.subscribe(load);
    return () => { live = false; stop(); };
  }, [store, ...deps]);
  return value;
}
