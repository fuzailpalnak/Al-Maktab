import { useSyncExternalStore } from "react";

/** A value kept in this browser and shared by every component that uses it. */
export function createStore<T extends object>(key: string, initial: T, onChange?: (value: T) => void) {
  const listeners = new Set<() => void>();
  let value = initial;
  const read = () => {
    try { value = { ...initial, ...JSON.parse(localStorage.getItem(key) ?? "{}") }; } catch { value = initial; }
  };
  read();
  const tell = () => { onChange?.(value); for (const l of listeners) l(); };
  // another tab changed it
  window.addEventListener("storage", (e) => { if (e.key === key) { read(); tell(); } });
  const store = {
    get: () => value,
    set(change: Partial<T>) {
      value = { ...value, ...change };
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is off: keep it for this visit */ }
      tell();
    },
    use: () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, store.get),
  };
  return store;
}
