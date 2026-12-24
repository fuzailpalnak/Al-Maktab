import { createStore } from "./store.ts";

/** `page` is the printed page the part begins on. Places kept before books were read by topic have only that. */
export interface Place { page: number; topic?: number; part?: number; /** When it was read, in ms */ at?: number }

interface Progress { places: Record<string, Place>; pages: Record<string, number>; last: number | null }
/** Where each book was left, by book id, and the book read last. */
export const progress = createStore<Progress>("almaktab.progress", { places: {}, pages: {}, last: null });

export const saveProgress = (bookId: number, place: Place) =>
  progress.set({ places: { ...progress.get().places, [bookId]: { ...place, at: Date.now() } }, last: bookId });

export function placeIn({ places, pages }: Progress, bookId: number | null): Place | undefined {
  if (bookId === null) return undefined;
  return places[bookId] ?? (pages[bookId] ? { page: pages[bookId] } : undefined);
}

export const topicPath = (bookId: number, topic: number, part = 1) => `/books/${bookId}/topics/${topic}${part > 1 ? `/${part}` : ""}`;
export const placePath = (bookId: number, place: Place) =>
  (place.topic === undefined ? `/books/${bookId}/${place.page}` : topicPath(bookId, place.topic, place.part));
