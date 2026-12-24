import { useSyncExternalStore } from "react";

/** The footnote whose marker or text is pointed at, else the one clicked. Only its marker and its note draw again. */
let over: number | null = null, clicked: number | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

export const noteLinks = {
  point: (id: number | null) => { over = id; tell(); },
  click: (id: number | null) => { clicked = id; over = null; tell(); },
};
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** Whether this footnote is linked now, and whether by a click. */
export const useLinked = (id: number) => useSyncExternalStore(listen, () => (over ?? clicked) === id);
export const useClicked = (id: number) => useSyncExternalStore(listen, () => clicked === id);

const narrow = matchMedia("(max-width: 1023px)");
const watch = (l: () => void) => { narrow.addEventListener("change", l); return () => narrow.removeEventListener("change", l); };
/** One column: footnotes stand under their paragraph. */
export const useNarrow = () => useSyncExternalStore(watch, () => narrow.matches);
