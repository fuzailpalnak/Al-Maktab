import { createHash, randomBytes } from "node:crypto";
import { STATUS_CODES } from "node:http";
import { ApiError, Me, Session, SignIn, SyncReply, SyncRequest } from "@almaktab/contracts";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError, type FastifyRequest } from "fastify";
import pg from "pg";
import Type from "typebox";
import type { Config } from "./config.ts";
import { mayReturn, realGoogle, sealer, type Google, type Person } from "./google.ts";
import { sync } from "./sync.ts";

pg.types.setTypeParser(pg.types.builtins.INT8, Number); // revs and times stay far below 2^53

const digest = (token: string) => createHash("sha256").update(token).digest();
const refuse = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

/** Builds the server without listening, so tests can call it directly. */
export async function buildApp(config: Config, google: Google | null = config.googleId && config.googleSecret ? realGoogle(config.googleId, config.googleSecret) : null) {
  const app = Fastify({
    logger: { level: config.logLevel }, trustProxy: (_address, hop) => hop < config.trustProxy, bodyLimit: 32 * 1024 * 1024,
  }).withTypeProvider<TypeBoxTypeProvider>();
  const db = new pg.Pool({ connectionString: config.databaseUrl, max: config.dbPoolMax, connectionTimeoutMillis: 10_000, statement_timeout: 15_000, application_name: "almaktab-notes" });
  db.on("error", (error) => app.log.error(error, "idle database connection failed"));
  app.addHook("onClose", () => db.end());
  app.addHook("onSend", async (_, reply) => { reply.header("cache-control", "no-store"); });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (statusCode >= 500) request.log.error(error);
    const message = statusCode >= 500 ? "Something went wrong" : error.message;
    return reply.code(statusCode).send({ statusCode, error: STATUS_CODES[statusCode] ?? "Error", message });
  });
  if (config.corsOrigins.length) await app.register(cors, { origin: config.corsOrigins, methods: ["GET", "POST"] });
  await app.register(rateLimit, { global: false });
  const seldom = { rateLimit: { max: config.signInsPerMinute, timeWindow: "1 minute", errorResponseBuilder: () => refuse(429, "Too many tries. Wait a minute and try again.") } };

  const { seal, open } = sealer(config.googleSecret || randomBytes(32).toString("hex"));
  const problem = (back: string, text: string) => `${back}?${new URLSearchParams({ problem: text })}`;

  /** Whose phone is asking. That they were here is written once a day: writing it each time would be most of all writing. */
  const user = async (request: FastifyRequest): Promise<{ id: number; cloud: boolean }> => {
    const token = /^Bearer (\S{20,100})$/.exec(request.headers.authorization ?? "")?.[1];
    const { rows: [found] } = token ? await db.query<{ id: number; cloud: boolean; new_day: boolean }>(`SELECT u.id, u.cloud, s.used_at < now() - interval '20 hours' AS new_day
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1`, [digest(token)]) : { rows: [] };
    if (!found) throw refuse(401, "Sign in again to go on.");
    if (found.new_day) await db.query("WITH s AS (UPDATE sessions SET used_at = now() WHERE token_hash = $1) UPDATE users SET seen_at = now() WHERE id = $2", [digest(token!), found.id]);
    return found;
  };
  /** Gives a place while there are any, first to those who joined first: those still waiting are counted as if they had one. */
  const place = async (id: number): Promise<boolean> => {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(727101)"); // one at a time, or two people would get the last place
      const { rows: [now] } = await client.query<{ cloud: boolean }>(`UPDATE users u SET cloud = true
        WHERE id = $1 AND (cloud OR (SELECT count(*) FROM users o WHERE o.cloud OR o.id < u.id) < $2) RETURNING cloud`, [id, config.places]);
      await client.query("COMMIT");
      return !!now;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };

  app.get("/health/live", async () => ({ status: "ok" }));
  app.get("/health/ready", async () => { await db.query("SELECT 1"); return { status: "ok" }; });

  /*
   * Signing in: the app makes a secret (`verifier`) and opens `start` in the phone's browser with the secret's hash. The person
   * chooses an account at Google, which sends them to `done`, and that sends them back to the app with a ticket. The app
   * trades it for a session, and only with the secret: a ticket that ends up elsewhere is worth nothing.
   */
  const Start = Type.Object({ challenge: Type.String({ pattern: "^[0-9a-f]{64}$" }), back: Type.String({ maxLength: 200 }) });
  const redirect = (request: FastifyRequest) => `${request.protocol}://${request.host}/v1/google/done`; // Google takes only those registered with it
  app.get("/v1/google/start", { schema: { querystring: Start } }, async (request, reply) => {
    const { challenge, back } = request.query;
    if (!mayReturn(back, config.testing)) throw refuse(400, "This app cannot be signed in to from here.");
    if (!google) return reply.redirect(problem(back, "Signing in is not set up on this server yet."));
    return reply.redirect(google.page(seal("state", { challenge, back }, 15 * 60), redirect(request)));
  });
  const Done = Type.Object({ state: Type.String({ maxLength: 2000 }), code: Type.Optional(Type.String({ maxLength: 2000 })) });
  app.get("/v1/google/done", { schema: { querystring: Done } }, async (request, reply) => {
    const state = open<{ challenge: string; back: string }>("state", request.query.state), { code } = request.query;
    if (!state || !google) throw refuse(400, "This took too long. Go back to the app and sign in again.");
    if (!code) return reply.redirect(problem(state.back, "")); // they changed their mind
    try {
      const person = await google.person(code, redirect(request));
      return reply.redirect(`${state.back}?${new URLSearchParams({ ticket: seal("ticket", { ...person, challenge: state.challenge }, 5 * 60) })}`);
    } catch (error) {
      request.log.error(error);
      return reply.redirect(problem(state.back, "Google could not sign you in. Try again."));
    }
  });
  app.post("/v1/session", { config: seldom, schema: { body: SignIn, response: { 200: Session, "4xx": ApiError } } }, async (request) => {
    const ticket = open<Person & { challenge: string }>("ticket", request.body.ticket);
    if (!ticket || digest(request.body.verifier).toString("hex") !== ticket.challenge) throw refuse(401, "This took too long. Sign in again.");
    const { rows: [known] } = await db.query<{ id: number }>("UPDATE users SET email = $2, name = $3, seen_at = now() WHERE google = $1 RETURNING id", [ticket.google, ticket.email, ticket.name]);
    // looked for first: an INSERT that finds the person there would still use up a number
    const { id } = known ?? (await db.query<{ id: number }>("INSERT INTO users (google, email, name) VALUES ($1, $2, $3) ON CONFLICT (google) DO UPDATE SET seen_at = now() RETURNING id", [ticket.google, ticket.email, ticket.name])).rows[0]!;
    const token = randomBytes(32).toString("base64url");
    await db.query("DELETE FROM sessions WHERE used_at < now() - interval '1 year'"); // phones that are gone
    await db.query("INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)", [digest(token), id]);
    return { token, userId: String(id), email: ticket.email, cloud: await place(id) };
  });
  /** Asked once a day by phones without a place: there may be one now. */
  app.post("/v1/me", { schema: { response: { 200: Me, "4xx": ApiError } } }, async (request) => {
    const { id, cloud } = await user(request);
    return { cloud: cloud || await place(id) };
  });
  app.post("/v1/session/end", { schema: { response: { 200: Type.Object({}), "4xx": ApiError } } }, async (request) => {
    const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
    if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [digest(token)]);
    return {};
  });
  /** For good, with every note. */
  app.post("/v1/account/delete", { config: seldom, schema: { response: { 200: Type.Object({}), "4xx": ApiError } } }, async (request) => {
    await db.query("DELETE FROM users WHERE id = $1", [(await user(request)).id]);
    return {};
  });
  app.post("/v1/sync", { schema: { body: SyncRequest, response: { 200: SyncReply, "4xx": ApiError } } }, async (request) => {
    const { id, cloud } = await user(request);
    if (!cloud) throw refuse(403, "Your notes are kept on this phone only.");
    return sync(db, id, request.body, config.placeSize * 1024 * 1024);
  });
  return app;
}
