import type { BookDetail, BookList, Page, PageWindow } from "@almaktab/contracts";
import { toBook, toPages, toToc } from "./mapper.ts";
import type { BookRow, BooksRepository } from "./repository.ts";

const STREAM_BATCH = 25; // pages read from the database at a time

export class BooksService {
  readonly #repo: BooksRepository;

  constructor(repo: BooksRepository) {
    this.#repo = repo;
  }

  find(id: number): Promise<BookRow | undefined> {
    return this.#repo.find(id);
  }

  async list(after: number, limit: number): Promise<BookList> {
    const rows = await this.#repo.list(after, limit + 1);
    const books = rows.slice(0, limit).map(toBook);
    return { books, nextAfter: rows.length > limit ? books.at(-1)!.id : null };
  }

  async detail(book: BookRow): Promise<BookDetail> {
    return { ...toBook(book), toc: toToc(await this.#repo.sections(book.document_id)) };
  }

  async window(book: BookRow, from: number, limit: number): Promise<PageWindow> {
    const to = Math.min(from + limit - 1, book.page_count);
    return {
      bookId: book.id, edition: book.document_id, pageCount: book.page_count,
      nextFrom: to < book.page_count ? to + 1 : null,
      pages: await this.#pages(book, from, to),
    };
  }

  /**
   * The whole book, one page per line. Reads a batch only when the client has taken the last one,
   * and holds no database connection in between, so slow readers cost nothing.
   */
  async *lines(book: BookRow, signal: AbortSignal): AsyncGenerator<string> {
    for (let from = 1; from <= book.page_count && !signal.aborted; from += STREAM_BATCH) {
      const pages = await this.#pages(book, from, Math.min(from + STREAM_BATCH - 1, book.page_count));
      yield pages.map((p) => `${JSON.stringify(p)}\n`).join("");
    }
  }

  async #pages(book: BookRow, from: number, to: number): Promise<Page[]> {
    const blocks = await this.#repo.blocks(book.document_id, from, to);
    const sections = await this.#repo.sections(book.document_id, [...new Set(blocks.map((b) => b.section_ordinal))]);
    return toPages(from, to, blocks, sections, book.pages_lost);
  }
}
