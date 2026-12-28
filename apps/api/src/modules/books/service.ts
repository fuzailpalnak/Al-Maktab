import type { Block, BookDetail, BookList, Footnote, Page, PageWindow, StudyBook, Topic } from "@almaktab/contracts";
import { NotFound } from "../../lib/errors.ts";
import { toBlock, toBook, toFootnote, toPages, toToc } from "./mapper.ts";
import type { BookRow, BooksRepository } from "./repository.ts";
import { toStudy } from "./study.ts";

const STREAM_BATCH = 25; // pages read from the database at a time

const western = (label: string) => label.replace(/[٠-٩۰-۹]/g, (d) => String((d.codePointAt(0)! & 0xf) % 10));

/** A marker printed ۱ whose footnote is printed 1 was not recognised by the extractor. */
function linkByLabel(blocks: Block[], footnotes: Footnote[]): void {
  for (const block of blocks) for (const ref of block.footnoteRefs) {
    ref.footnoteId ??= footnotes.find((n) => n.page === block.page && n.label === western(ref.label))?.id ?? null;
  }
}

export class BooksService {
  readonly #repo: BooksRepository;
  readonly #pdfs: boolean;

  constructor(repo: BooksRepository, pdfs: boolean) {
    this.#repo = repo;
    this.#pdfs = pdfs;
  }

  find(id: number): Promise<BookRow | undefined> {
    return this.#repo.find(id);
  }

  async list(after: number, limit: number): Promise<BookList> {
    const rows = await this.#repo.list(after, limit + 1);
    const books = rows.slice(0, limit).map((row) => toBook(row, this.#pdfs));
    return { books, nextAfter: rows.length > limit ? books.at(-1)!.id : null };
  }

  async detail(book: BookRow): Promise<BookDetail> {
    const sections = await this.#repo.sections(book.document_id);
    return { ...toBook(book, this.#pdfs), toc: toToc(sections), topics: await this.#topics(book, sections.at(-1)?.ordinal ?? 0) };
  }

  /** The whole book for the notes app, which reads it offline. */
  async study(book: BookRow): Promise<StudyBook> {
    const sections = await this.#repo.sections(book.document_id);
    const [rows, passages] = await Promise.all([
      this.#repo.sectionBlocks(book.document_id, 0, sections.at(-1)?.ordinal ?? 0), this.#repo.passages(book.id),
    ]);
    return { ...toBook(book, this.#pdfs), sections: toStudy(book.id, book.page_count, rows, sections, passages, book.pages_lost) };
  }

  /** The topic in which `section` is read: itself, or the next one when it is only a title. */
  async topic(book: BookRow, section: number): Promise<Topic> {
    const last = (await this.#repo.sections(book.document_id)).at(-1)?.ordinal ?? 0;
    const topics = await this.#topics(book, last);
    const at = topics.findIndex((t) => t >= section);
    if (at < 0) throw new NotFound(`Book ${book.id} has no section ${section}`);
    const id = topics[at]!;
    const [rows, [next]] = await Promise.all([
      this.#repo.sectionBlocks(book.document_id, (topics[at - 1] ?? -1) + 1, id),
      this.#repo.sections(book.document_id, [id + 1]),
    ]);
    const from = at === 0 ? 1 : rows.find((r) => r.kind !== "footnote")?.page_start ?? 1;
    const to = next?.page ?? book.page_count + 1;
    const blocks = rows.filter((r) => r.kind !== "footnote").map(toBlock);
    const footnotes = rows.filter((r) => r.kind === "footnote").map(toFootnote);
    linkByLabel(blocks, footnotes);
    return {
      bookId: book.id, edition: book.document_id, id, blocks, footnotes,
      lostPages: book.pages_lost.filter((p) => p >= from && p < to),
    };
  }

  /** `last`: the book's last section, which is a topic even without text, as no other follows. */
  async #topics(book: BookRow, last: number): Promise<number[]> {
    const topics = await this.#repo.sectionsWithText(book.document_id);
    return topics.at(-1) === last ? topics : [...topics, last];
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
