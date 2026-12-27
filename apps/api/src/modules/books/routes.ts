import { Readable } from "node:stream";
import { ApiError, BookDetail, BookList, PageWindow, StudyBook, Topic } from "@almaktab/contracts";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import Type from "typebox";
import { NotFound } from "../../lib/errors.ts";
import type { BookRow } from "./repository.ts";
import type { BooksService } from "./service.ts";

/** Raise when the page JSON changes shape, so caches do not serve the old one. */
const PAGE_FORMAT = 2;

export const BookParams = Type.Object({ id: Type.Integer({ minimum: 1, maximum: 2 ** 31 - 1 }) });

export async function findBook(books: BooksService, id: number): Promise<BookRow> {
  const book = await books.find(id);
  if (!book) throw new NotFound(`There is no book ${id}`);
  return book;
}

/** An edition's text never changes, so its id is the ETag: a match is answered without reading any text. */
function notModified(request: FastifyRequest, reply: FastifyReply, book: BookRow, part: string): boolean {
  const etag = `W/"${book.document_id}-${PAGE_FORMAT}-${part}"`;
  reply.header("etag", etag).header("cache-control", "public, max-age=300, stale-while-revalidate=86400");
  const sent = request.headers["if-none-match"];
  return sent === "*" || !!sent?.split(",").some((t) => t.trim().replace(/^(W\/)?/, "W/") === etag);
}

/** For replies that are not JSON, which the response schemas do not describe. */
const untyped = (reply: unknown) => reply as FastifyReply;

export const bookRoutes: FastifyPluginAsyncTypebox<{ books: BooksService }> = async (app, { books }) => {
  app.get("/books", {
    schema: {
      tags: ["books"], summary: "The books, in order of id",
      querystring: Type.Object({
        after: Type.Integer({ minimum: 0, maximum: 2 ** 31 - 1, default: 0 }),
        limit: Type.Integer({ minimum: 1, maximum: 200, default: 50 }),
      }),
      response: { 200: BookList },
    },
  }, async (request, reply) => {
    reply.header("cache-control", "public, max-age=60");
    return books.list(request.query.after, request.query.limit);
  });

  app.get("/books/:id", {
    schema: {
      tags: ["books"], summary: "One book with its table of contents",
      params: BookParams, response: { 200: BookDetail, 404: ApiError },
    },
  }, async (request, reply) => {
    const book = await findBook(books, request.params.id);
    reply.header("cache-control", "public, max-age=60");
    return books.detail(book);
  });

  app.get("/books/:id/pages", {
    schema: {
      tags: ["books"], summary: "A few pages of text at a time",
      params: BookParams,
      querystring: Type.Object({
        from: Type.Integer({ minimum: 1, maximum: 2 ** 31 - 1, default: 1 }),
        limit: Type.Integer({ minimum: 1, maximum: 50, default: 10 }),
      }),
      response: { 200: PageWindow, 404: ApiError },
    },
  }, async (request, reply) => {
    const { from, limit } = request.query;
    const book = await findBook(books, request.params.id);
    if (from > book.page_count) throw new NotFound(`Book ${book.id} has ${book.page_count} pages`);
    if (notModified(request, untyped(reply), book, `${from}-${limit}`)) return untyped(reply).code(304).send();
    return books.window(book, from, limit);
  });

  app.get("/books/:id/topics/:section", {
    schema: {
      tags: ["books"], summary: "One topic: a section's text with its footnotes",
      description: "A section that is only a title is served with the topic it introduces.",
      params: Type.Object({ ...BookParams.properties, section: Type.Integer({ minimum: 0, maximum: 2 ** 31 - 1 }) }),
      response: { 200: Topic, 404: ApiError },
    },
  }, async (request, reply) => {
    const { id, section } = request.params;
    const book = await findBook(books, id);
    if (notModified(request, untyped(reply), book, `topic-${section}`)) return untyped(reply).code(304).send();
    return books.topic(book, section);
  });

  app.get("/books/:id/study", {
    schema: {
      tags: ["books"], summary: "The whole book for taking notes",
      description: "Sections of texts under permanent keys. The same verse or hadith has the same key in every book.",
      params: BookParams, response: { 200: StudyBook, 404: ApiError },
    },
  }, async (request, reply) => {
    const book = await findBook(books, request.params.id);
    reply.header("cache-control", "public, max-age=300");
    return books.study(book);
  });

  app.get("/books/:id/stream", {
    schema: {
      tags: ["books"], summary: "The whole book as NDJSON, one page per line",
      description: "Each line is a page as in /pages. A connection that breaks mid-way ends in an error, not early.",
      params: BookParams, response: { 404: ApiError },
    },
  }, async (request, reply) => {
    const book = await findBook(books, request.params.id);
    const out = untyped(reply);
    if (notModified(request, out, book, "all")) return out.code(304).send();
    out.type("application/x-ndjson; charset=utf-8").header("x-page-count", book.page_count);
    if (request.method === "HEAD") return out.send();
    return out.send(Readable.from(books.lines(book, request.signal), { objectMode: false, highWaterMark: 1 }));
  });
};
