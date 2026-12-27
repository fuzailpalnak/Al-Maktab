import { createContext, use, useEffect, useState, type DependencyList } from "react";
import type { Store } from "./store.ts";

export const StoreContext = createContext<Store | null>(null);
export const useStore = () => use(StoreContext)!;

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
