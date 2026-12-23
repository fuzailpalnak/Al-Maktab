import type { ApiError, Book, BookDetail, BookList, PageWindow, SearchResult } from "@almaktab/contracts";
import { useCallback, useEffect, useState } from "react";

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
  search: (q: string, bookId: number | null, cursor?: string) => {
    const p = new URLSearchParams({ q, limit: "20" });
    if (bookId) p.set("bookId", String(bookId));
    if (cursor) p.set("cursor", cursor);
    return `/search?${p}`;
  },
  file: (id: number) => `/v1/books/${id}/file`,
};

export const getPages = (id: number, from: number, limit: number, signal?: AbortSignal) =>
  get<PageWindow>(`/books/${id}/pages?from=${from}&limit=${limit}`, signal);
export const getSearch = (q: string, bookId: number | null, cursor?: string) =>
  get<SearchResult>(paths.search(q, bookId, cursor));

const cache = new Map<string, unknown>();
const CACHED = 50;

/** Loads `path` (null: nothing yet). What was loaded once shows at once, so going back keeps its place. */
export function useGet<T>(path: string | null): { data: T | undefined; error: Error | null; retry: () => void } {
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<{ path: string; error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path || cache.has(path)) return;
    const abort = new AbortController();
    get<T>(path, abort.signal).then((data) => {
      if (cache.size >= CACHED) cache.delete(cache.keys().next().value!);
      cache.set(path, data);
      redraw((n) => n + 1);
    }, (error: Error) => { if (!abort.signal.aborted) setFailed({ path, error }); });
    return () => abort.abort();
  }, [path, attempt]);
  const retry = useCallback(() => { setFailed(null); setAttempt((n) => n + 1); }, []);
  return {
    data: path ? cache.get(path) as T | undefined : undefined,
    error: failed && failed.path === path ? failed.error : null, retry,
  };
}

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
