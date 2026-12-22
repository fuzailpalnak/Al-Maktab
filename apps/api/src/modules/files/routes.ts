import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { ApiError } from "@almaktab/contracts";
import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { HttpError, NotFound } from "../../lib/errors.ts";
import { BookParams, findBook } from "../books/routes.ts";
import type { BooksService } from "../books/service.ts";

/** Path of a source file below `root`, or null if it points anywhere else. */
export function insideRoot(root: string, externalId: string): string | null {
  const path = relative(root, resolve(root, externalId));
  return path && !path.startsWith("..") && !isAbsolute(path) ? path : null;
}

export const fileRoutes: FastifyPluginAsyncTypebox<{ books: BooksService; root: string }> = async (app, { books, root }) => {
  app.get("/books/:id/file", {
    compress: false, // PDFs are compressed already, and byte ranges must match the file
    schema: {
      tags: ["books"], summary: "The original PDF",
      description: "Supports byte ranges (206), so a viewer such as PDF.js loads only the pages it shows.",
      params: BookParams, response: { 404: ApiError, 501: ApiError },
    },
  }, async (request, reply) => {
    const book = await findBook(books, request.params.id);
    if (book.source !== "local") throw new HttpError(501, `PDFs from ${book.source} are not served yet`);
    const path = insideRoot(root, book.external_id);
    const found = path === null ? null : await stat(resolve(root, path)).catch(() => null);
    if (path === null || !found?.isFile()) {
      request.log.error({ book: book.id }, "source file missing");
      throw new NotFound(`The PDF of book ${book.id} is not available`);
    }
    reply.header("content-disposition", `inline; filename="book-${book.id}.pdf"; filename*=UTF-8''${encodeRfc5987(book.file_name)}`);
    return reply.type("application/pdf").sendFile(path, { maxAge: "1h" });
  });
};

const encodeRfc5987 = (name: string) =>
  encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
