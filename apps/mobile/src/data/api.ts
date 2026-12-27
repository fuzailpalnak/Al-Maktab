import type { Book, BookList, StudyBook } from "@almaktab/contracts";
import Constants from "expo-constants";

/** While developing, the API runs on the computer that serves the app: the phone knows its address already. */
const devHost = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";
export const LIBRARY = process.env.EXPO_PUBLIC_LIBRARY_URL ?? `http://${devHost}:4000`;
export const NOTES = process.env.EXPO_PUBLIC_NOTES_URL ?? `http://${devHost}:4100`;

/** `message` can be shown as it is. */
export class Unreachable extends Error {}

export async function request<T>(url: string, init: RequestInit = {}, seconds = 30): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(url, { ...init, signal: AbortSignal.timeout?.(seconds * 1000) });
  } catch {
    throw new Unreachable("No connection. Check your internet and try again.");
  }
  const body = await reply.json().catch(() => null) as (T & { message?: string }) | null;
  if (!reply.ok || body === null) throw Object.assign(new Error(body?.message ?? "Something went wrong. Try again."), { status: reply.status });
  return body;
}

export async function allBooks(): Promise<Book[]> {
  const books: Book[] = [];
  for (let after: number | null = 0; after !== null;) {
    const page: BookList = await request<BookList>(`${LIBRARY}/v1/books?limit=200&after=${after}`);
    books.push(...page.books);
    after = page.nextAfter;
  }
  return books;
}
export const studyBook = (id: number) => request<StudyBook>(`${LIBRARY}/v1/books/${id}/study`, {}, 60);
