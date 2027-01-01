import type { StudySection } from "@almaktab/contracts";
import { FITS, fits, pageOfPassage, passagesFor, coreOf, type Choice, type SaidKind } from "../study/said.ts";
import { isShamela, pageOfKey, paragraphsIn, partsOf, readCard, readChapters, readFound, readLast, readPage, readPassages, forShamela, sectionsOf, SHAMELA, WHOLE, type Chapter, type Found, type Page, type Part } from "../study/shamela.ts";
import type { ShamelaBook, Store } from "./store.ts";

/** What stands at an address of shamela.ws, or null when nothing does. Fails without a connection. */
export type Get = (path: string, /** Sent along as a form */ form?: [string, string][]) => Promise<string | null>;
/** How much of a book is here while all of it is being fetched, 0 to 1; `failed` when that stopped. */
export interface Getting { far: number; failed: boolean }

/** So many requests at a time, all together: Shamela is free for everyone. */
const AT_ONCE = 4;
interface Job { run: () => Promise<void>; drop: () => void; group: Group }
/** Requests that make sense only together: when one fails, the rest are not sent. */
interface Group { soon: boolean; /** Before what is not `soon`, but after all that is */ next?: boolean; over: boolean }
const turnOf = (g: Group) => (g.soon ? 2 : g.next ? 1 : 0);
/** Shamela's number for the books of hadith themselves, among its kinds of books. */
const HADITH = "6";
/** So many authors in a row that do not come mean that the rest would not either. */
const LOST = 3;

/** Fetches books from Shamela straight to this phone. Our own servers never see them. */
export class Shamela {
  readonly #store: Store;
  readonly #get: Get;
  readonly #waiting: Job[] = [];
  #running = 0;
  readonly #parts = new Map<string, Promise<void>>();
  readonly #getting = new Map<number, Getting>();
  readonly #listeners = new Set<() => void>();

  constructor(store: Store, get: Get) {
    this.#store = store;
    this.#get = get;
  }

  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  /** Of a book that is being fetched whole. */
  getting = (bookId: number): Getting | null => this.#getting.get(bookId) ?? null;
  #tell(bookId: number, getting: Getting | null): void {
    if (getting) this.#getting.set(bookId, getting); else this.#getting.delete(bookId);
    for (const l of this.#listeners) l();
  }

  #fetch(path: string, group: Group, form?: [string, string][]): Promise<string | null> {
    return new Promise((done, fail) => {
      const job: Job = { group, drop: () => fail(new Error("Not needed any more.")), run: () => this.#get(path, form).then(done, (e: unknown) => { group.over = true; fail(e as Error); }) };
      // what someone waits for goes before what is fetched behind their back
      const at = this.#waiting.findIndex((j) => turnOf(j.group) < turnOf(group));
      if (at < 0) this.#waiting.push(job); else this.#waiting.splice(at, 0, job);
      this.#next();
    });
  }
  #next(): void {
    while (this.#running < AT_ONCE) {
      const job = this.#waiting.shift();
      if (!job) return;
      if (job.group.over) { job.drop(); continue; }
      this.#running++;
      void job.run().finally(() => { this.#running--; this.#next(); });
    }
  }

  /** Books by their Arabic names, with the authors that were asked for before. */
  async search(typed: string): Promise<Found[]> {
    const json = await this.#fetch(`/ajax/books/?term=${encodeURIComponent(forShamela(typed))}`, { soon: true, over: false });
    return Promise.all((json ? readFound(json) : []).map(async (f) => { const author = await this.#store.recall<string>(`author:${f.id}`); return author ? { ...f, author } : f; }));
  }
  /**
   * Who wrote these books, each from its own page there and told as soon as it is known; null when it cannot be known now.
   * Nobody has to wait for it: adding a book goes before. Returns what stops it.
   */
  authors(bookIds: number[], tell: (bookId: number, author: string | null) => void): () => void {
    const groups = bookIds.map((): Group => ({ soon: false, next: true, over: false })), stop = () => { for (const g of groups) g.over = true; };
    let lost = 0, live = true;
    bookIds.forEach((id, i) => void (async () => {
      let author: string | null = null;
      try {
        author = readCard(await this.#fetch(`/book/${id - SHAMELA}`, groups[i]!) ?? "")?.author ?? null;
        lost = 0;
        if (author) await this.#store.remember(`author:${id}`, author);
      } catch { if (++lost >= LOST) stop(); }
      if (live) tell(id, author);
    })());
    return () => { live = false; stop(); };
  }

  /**
   * A hadith or saying by a few of its words, in all books there. Hadith are looked for in the books of hadith first. Only these words are
   * sent. `stop` is called by who asked when they no longer want to know.
   */
  passages(typed: string, kind: SaidKind): { found: Promise<Choice[]>; stop: () => void } {
    const group: Group = { soon: true, over: false }, term = forShamela(typed);
    const ask = async (...form: [string, string][]) => passagesFor(typed, readPassages(await this.#fetch("/ajax/search", group, [["term", term], ...form]) ?? ""));
    return { found: (async () => { const first = kind === "hadith" ? await ask(["aqsam[]", HADITH]) : []; return first.length ? first : ask(); })(), stop: () => { group.over = true; } };
  }
  /** What stands at the places that notes from another phone are about. */
  async mentioned(): Promise<void> {
    for (const { key, kind, words } of await this.#store.unknown()) {
      const at = pageOfPassage(key), group: Group = { soon: false, over: false };
      if (!at) continue;
      const card = readCard(await this.#fetch(`/book/${at.book}`, group) ?? ""), json = await this.#fetch(`/ajax/pageContent/${at.book}/${at.page}`, group);
      const best = json ? paragraphsIn(readPage(json)).map((text) => ({ text, how: fits(words, text) })).sort((a, b) => b.how - a.how)[0] : undefined;
      if (card && best && best.how >= FITS) await this.#store.found(kind, { key, name: card.title, author: card.author, ref: null, text: coreOf(best.text, words) });
    }
  }

  /** Puts a book on the phone: all of a short one, and of a long one its contents. `title` as the search gave it. */
  async add(bookId: number, title: string | null, onFar?: (far: number) => void): Promise<{ whole: boolean }> {
    const id = bookId - SHAMELA, group: Group = { soon: true, over: false }, html = await this.#fetch(`/book/${id}`, group), card = html && readCard(html);
    if (!card) throw new Error("Shamela does not have this book any more.");
    const first = await this.#fetch(`/book/${id}/${card.chapters[0]?.page ?? 1}`, group), last = Math.max(readLast(first ?? "", id), readLast(html, id));
    if (!last) throw new Error("This book cannot be read as text.");
    const book: ShamelaBook = {
      id: bookId, title: { ur: null, ar: title ?? card.title, roman: null }, name: title ?? card.title, author: card.author, kind: "book", pageCount: last, edition: 1, hasPdf: false, sections: [], chapters: card.chapters,
    };
    const parts = partsOf(card.chapters, last), whole = last <= WHOLE, texts: StudySection[][] = [];
    if (whole) {
      let here = 0;
      texts.push(...await Promise.all(parts.map((p) => this.#read(book, p, group, () => onFar?.(++here / last)))));
    }
    await this.#store.saveShamela(book, parts, texts);
    return { whole };
  }

  async #read(book: ShamelaBook, { page: from, end }: Part, group: Group, onPage?: () => void): Promise<StudySection[]> {
    const starts = from === 1 || book.chapters.some((c) => c.page === from), numbers = Array.from({ length: end - from + 1 }, (_, i) => from + i);
    const [before, ...found] = await Promise.all([starts ? null : from - 1, ...numbers].map(async (n): Promise<Page | null> => {
      const json = n === null ? null : await this.#fetch(`/ajax/pageContent/${book.id - SHAMELA}/${n}`, group);
      if (n !== null && n >= from) onPage?.();
      return json ? readPage(json) : null;
    }));
    const pages = found.filter((p) => p !== null);
    if (!pages.length) throw new Error("Shamela does not have these pages any more.");
    return sectionsOf(pages, { bookId: book.id, title: book.title.ar!, chapters: book.chapters, before: before?.title || null });
  }

  /** One part of a book, unless it is here already. */
  part(bookId: number, nth: number, soon = true): Promise<void> {
    const key = `${bookId}/${nth}`, there = this.#parts.get(key);
    if (there && !soon) return there;
    const mine = (async () => {
      const book = await this.#store.shamela(bookId), part = (await this.#store.parts(bookId))[nth];
      if (!book || !part || part.here) return;
      await this.#store.savePart(book, nth, await this.#read(book, part, { soon, over: false }));
    })().finally(() => { if (this.#parts.get(key) === mine) this.#parts.delete(key); });
    this.#parts.set(key, mine);
    return mine;
  }
  /** All of a chapter that was opened, behind the reader's back. What does not come now is asked for again when it is read. */
  async pages(bookId: number, from: number, to: number): Promise<void> {
    try {
      for (const [nth, p] of (await this.#store.parts(bookId)).entries()) if (!p.here && p.page <= to && p.end >= from) await this.part(bookId, nth, false);
    } catch (e) { console.warn(e); }
  }
  /** The rest of a book, one part after the other, while the app is open. Goes on where it stopped. */
  async all(bookId: number): Promise<void> {
    if (this.#getting.get(bookId)?.failed === false) return;
    const parts = await this.#store.parts(bookId), last = parts.at(-1)?.end ?? 1;
    let here = parts.reduce((n, p) => n + (p.here ? p.end - p.page + 1 : 0), 0);
    this.#tell(bookId, { far: here / last, failed: false });
    try {
      for (const [nth, p] of parts.entries()) {
        if (p.here) continue;
        await this.part(bookId, nth, false);
        this.#tell(bookId, { far: (here += p.end - p.page + 1) / last, failed: false });
      }
      this.#tell(bookId, null);
    } catch (e) {
      console.warn(e);
      this.#tell(bookId, { far: here / last, failed: true });
    }
  }

  /** What stands inside a line of the contents. Kept, so that it opens without internet the next time. */
  async inside(bookId: number, node: number): Promise<Chapter[]> {
    const key = `inside:${bookId}:${node}`, known = await this.#store.recall<Chapter[]>(key);
    if (known) return known;
    const html = await this.#fetch(`/ajax/titlechilds/${bookId - SHAMELA}/${node}`, { soon: true, over: false }), found = html ? readChapters(html) : [];
    if (found.length) await this.#store.remember(key, found);
    return found;
  }

  /** After signing in on a new phone: a book that has notes, and those of its parts that the notes stand on. */
  async restore(bookId: number): Promise<void> {
    if (!isShamela(bookId)) return;
    if (!(await this.#store.shamela(bookId))) await this.add(bookId, null);
    const parts = await this.#store.parts(bookId), pages = (await this.#store.awayIn(bookId)).map(pageOfKey);
    for (const [nth, p] of parts.entries()) if (!p.here && pages.some((n) => n !== null && n >= p.page && n <= p.end)) await this.part(bookId, nth, false);
  }
}
