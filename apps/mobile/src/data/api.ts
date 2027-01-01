import type { Book, BookList, StudyBook } from "@almaktab/contracts";
import Constants from "expo-constants";
import { Platform } from "react-native";
import type { Get } from "./shamela.ts";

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

/** Shamela lets no other website read it: in a browser, only used for trying the app out, metro.config.cjs passes requests on. */
const SHAMELA = Platform.OS === "web" ? "/shamela" : "https://shamela.ws";
/** Tried once more after a moment: among hundreds of pages one gets lost now and then. */
export const fromShamela: Get = async (path, form) => {
  for (let tries = 2; ; tries--) {
    let reply: Response | null = null;
    try {
      reply = await fetch(`${SHAMELA}${path}`, { signal: AbortSignal.timeout?.(20_000), ...(form && { method: "POST", body: form.map((f) => f.map(encodeURIComponent).join("=")).join("&"), headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", "x-requested-with": "XMLHttpRequest" } }) });
      if (reply.ok) return await reply.text();
    } catch { /* no connection, or it broke off */ }
    if (reply?.status === 404) return null;
    if (tries <= 1) throw new Unreachable("Shamela does not answer. Check your internet and try again.");
    await new Promise((done) => setTimeout(done, 1500));
  }
};
