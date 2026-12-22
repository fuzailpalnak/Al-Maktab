import { ApiError, SearchResult } from "@almaktab/contracts";
import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import Type from "typebox";
import type { SearchService } from "./service.ts";

export const searchRoutes: FastifyPluginAsyncTypebox<{ search: SearchService }> = async (app, { search }) => {
  app.get("/search", {
    schema: {
      tags: ["search"], summary: "Search the Arabic text of all books",
      description: [
        "Harakat and letter variants (ي ى ی, ك ک, ه ة, أ إ آ) never matter.",
        "Words may stand in any order and also match with prefixes attached (صلاة finds والصلاة); exact matches come first.",
        'Use "…" for exact words in order, and -word to leave a word out.',
        "A hit is a whole passage, such as one hadith, with its book, section, pages, printed references and footnotes.",
      ].join(" "),
      querystring: Type.Object({
        q: Type.String({ minLength: 1, maxLength: 300 }),
        bookId: Type.Optional(Type.Array(Type.Integer({ minimum: 1, maximum: 2 ** 31 - 1 }), {
          maxItems: 100, description: "Only these books; repeat for several",
        })),
        limit: Type.Integer({ minimum: 1, maximum: 50, default: 20 }),
        cursor: Type.Optional(Type.String({ maxLength: 40, description: "nextCursor of the previous results" })),
      }),
      response: { 200: SearchResult, 400: ApiError },
    },
  }, async (request, reply) => {
    const { q, bookId, limit, cursor } = request.query;
    const result = await search.search(q, bookId ?? null, limit, cursor);
    reply.header("cache-control", "public, max-age=60");
    return result;
  });
};
