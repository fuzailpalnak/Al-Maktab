import { STATUS_CODES } from "node:http";
import { constants } from "node:zlib";
import compress from "@fastify/compress";
import cors from "@fastify/cors";
import etag from "@fastify/etag";
import fastifyStatic from "@fastify/static";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError } from "fastify";
import type { Config } from "./config.ts";
import { createPool } from "./db/pool.ts";
import { BooksRepository } from "./modules/books/repository.ts";
import { bookRoutes } from "./modules/books/routes.ts";
import { BooksService } from "./modules/books/service.ts";
import { fileRoutes } from "./modules/files/routes.ts";
import { healthRoutes } from "./modules/health/routes.ts";
import { SearchRepository } from "./modules/search/repository.ts";
import { searchRoutes } from "./modules/search/routes.ts";
import { SearchService } from "./modules/search/service.ts";

/** Builds the server without listening, so tests can call it directly. */
export async function buildApp(config: Config) {
  const app = Fastify({ logger: { level: config.logLevel } }).withTypeProvider<TypeBoxTypeProvider>();

  const db = createPool(config);
  db.on("error", (error) => app.log.error(error, "idle database connection failed"));
  app.addHook("onClose", () => db.end());

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    // 501 is our own message; other server errors may carry internals, so they only go to the log
    const hidden = statusCode >= 500 && statusCode !== 501;
    if (hidden) request.log.error(error);
    return reply.code(statusCode).removeHeader("etag").header("cache-control", "no-store").send({
      statusCode, error: STATUS_CODES[statusCode] ?? "Error", message: hidden ? "Something went wrong" : error.message,
    });
  });

  if (config.corsOrigins.length > 0) {
    await app.register(cors, {
      origin: config.corsOrigins, methods: ["GET", "HEAD"],
      exposedHeaders: ["accept-ranges", "content-range", "content-length", "etag", "x-page-count"],
    });
  }
  await app.register(compress, {
    threshold: 1024,
    customTypes: /^text\/|[/+](?:json|javascript|x-ndjson|xml)(?:;|$)/, // the default leaves out NDJSON
    // flush after every chunk: a streamed book must arrive as it is read
    zlibOptions: { level: 6, flush: constants.Z_SYNC_FLUSH },
    brotliOptions: {
      flush: constants.BROTLI_OPERATION_FLUSH, params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
    },
  });
  await app.register(etag, { weak: true });
  if (config.docs) { // loaded only here: it brings files of its own, which the packed version leaves out
    await app.register((await import("@fastify/swagger")).default, {
      openapi: { info: { title: "Al-Maktab API", version: "1", description: "Books, their text page by page, the original PDFs, and Arabic search." } },
    });
    await app.register((await import("@fastify/swagger-ui")).default, { routePrefix: "/docs" });
  }

  const books = new BooksService(new BooksRepository(db), config.filesRoot !== null);
  await app.register(healthRoutes, { db });
  await app.register(bookRoutes, { prefix: "/v1", books });
  if (config.filesRoot !== null) {
    await app.register(fastifyStatic, { root: config.filesRoot, serve: false });
    await app.register(fileRoutes, { prefix: "/v1", books, root: config.filesRoot });
  }
  await app.register(searchRoutes, { prefix: "/v1", search: new SearchService(new SearchRepository(db)) });
  return app;
}
