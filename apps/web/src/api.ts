import type { ApiError, Book, BookDetail, BookList, PageWindow, SearchResult, Topic } from "@almaktab/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

export class RequestFailed extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/v1${path}`, { signal });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as ApiError | null;
    throw new RequestFailed(response.status, body?.message ?? response.statusText);
  }
  return response.json() as Promise<T>;
}

export const paths = {
  book: (id: number) => `/books/${id}`,
  topic: (id: number, section: number) => `/books/${id}/topics/${section}`,
  page: (id: number, page: number) => `/books/${id}/pages?from=${page}&limit=1`,
  search: (q: string, bookId: number | null, cursor?: string) => {
    const p = new URLSearchParams({ q, limit: "20" });
    if (bookId) p.set("bookId", String(bookId));
    if (cursor) p.set("cursor", cursor);
    return `/search?${p}`;
  },
  file: (id: number) => `/v1/books/${id}/file`,
};

export const getSearch = (q: string, bookId: number | null, cursor?: string) =>
  get<SearchResult>(paths.search(q, bookId, cursor));

/** Loads these again from the server and puts them in the browser's cache in place of its old copies. */
export async function renew(...stale: string[]): Promise<void> {
  const responses = await Promise.all(stale.map((path) => fetch(`/v1${path}`, { cache: "reload" })));
  await Promise.all(responses.map((r) => r.arrayBuffer())); // stored only once read to the end
}

const cache = new Map<string, unknown>();
const CACHED = 50;

/** Loads `path` (null: nothing yet). What was loaded once shows at once, so going back keeps its place. */
export function useGet<T>(path: string | null): { data: T | undefined; error: Error | null; retry: () => void } {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<{ path: string; error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const held = useRef<{ path: string; data: unknown } | null>(null);
  useEffect(() => {
    if (!path || held.current?.path === path) return;
    if (cache.has(path)) { redraw((n) => n + 1); return; } // it came in since this was drawn
    const abort = new AbortController();
    get<T>(path, abort.signal).then((data) => {
      if (cache.size >= CACHED) cache.delete(cache.keys().next().value!);
      cache.set(path, data);
      redraw((n) => n + 1);
    }, (error: Error) => { if (!abort.signal.aborted) setFailed({ path, error }); });
    return () => abort.abort();
  }, [path, attempt]);
  const retry = useCallback(() => { setFailed(null); setAttempt((n) => n + 1); }, []);
  // what is on the screen stays, also when the cache has made room for something newer
  if (path && cache.has(path)) {
    const data = cache.get(path);
    cache.delete(path); // used last, dropped last
    cache.set(path, data);
    held.current = { path, data };
  }
  return {
    data: held.current && held.current.path === path ? held.current.data as T : undefined,
    error: failed && failed.path === path ? failed.error : null, retry,
  };
}

export const useTopic = (id: number, section: number | null) => useGet<Topic>(section === null ? null : paths.topic(id, section));
export const usePage = (id: number, page: number) => useGet<PageWindow>(paths.page(id, page));
export const useBook = (id: number) => useGet<BookDetail>(paths.book(id));

/** Every book. The API gives at most 200 at a time. */
let all: Promise<Book[]> | null = null;
let loaded: Book[] | undefined;
async function loadBooks(): Promise<Book[]> {
  const books: Book[] = [];
  for (let after: number | null = 0; after !== null;) {
    const page: BookList = await get(`/books?limit=200&after=${after}`);
    books.push(...page.books);
    after = page.nextAfter;
  }
  return loaded = books;
}
export function useBooks(): { data: Book[] | undefined; error: Error | null; retry: () => void } {
  const [, redraw] = useState(0);
  const [error, setError] = useState<Error | null>(null);
  const load = useCallback(() => {
    setError(null);
    all ??= loadBooks();
    all.then(() => redraw((n) => n + 1), (e: Error) => { all = null; setError(e); });
  }, []);
  useEffect(() => { if (!loaded) load(); }, [load]);
  return { data: loaded, error, retry: load };
}
