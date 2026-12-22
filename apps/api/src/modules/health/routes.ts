import type { FastifyPluginAsync } from "fastify";
import type pg from "pg";

export const healthRoutes: FastifyPluginAsync<{ db: pg.Pool }> = async (app, { db }) => {
  const hidden = { schema: { hide: true }, logLevel: "warn" as const };
  // live: the process answers. ready: it can also reach the database, so it may receive traffic.
  app.get("/health/live", hidden, async () => ({ status: "ok" }));
  app.get("/health/ready", hidden, async (request, reply) => {
    try {
      await db.query("SELECT 1");
      return { status: "ok" };
    } catch (error) {
      request.log.error(error, "database not reachable");
      return reply.code(503).send({ status: "unavailable" });
    }
  });
};
