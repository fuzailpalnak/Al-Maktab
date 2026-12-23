import { createStore } from "./store.ts";

/** The page each book was left at, by book id, and the book read last. */
export const progress = createStore<{ pages: Record<string, number>; last: number | null }>(
  "almaktab.progress", { pages: {}, last: null },
);
export const saveProgress = (bookId: number, page: number) =>
  progress.set({ pages: { ...progress.get().pages, [bookId]: page }, last: bookId });
