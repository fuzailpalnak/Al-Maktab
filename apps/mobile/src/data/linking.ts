import type { Store } from "./store.ts";

/** Compares what is new with what is here, a moment after every change: a note, a book, or notes that came from the server. */
export function keepLinking(store: Store, wait = 600): () => void {
  let soon: ReturnType<typeof setTimeout> | undefined, busy = false, again = false;
  const go = async (): Promise<void> => {
    if (busy) { again = true; return; }
    busy = true;
    try { do { again = false; await store.link(); } while (again); } catch (e) { console.error(e); } // tried again at the next change
    busy = false;
  };
  const later = () => { clearTimeout(soon); soon = setTimeout(() => void go(), wait); };
  later();
  const stop = store.subscribe(later);
  return () => { clearTimeout(soon); stop(); };
}
