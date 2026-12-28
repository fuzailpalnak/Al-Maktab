import { createHash, randomBytes } from "node:crypto";
import { STATUS_CODES } from "node:http";
import { ApiError, Credentials, Session, SyncReply, SyncRequest } from "@almaktab/contracts";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError, type FastifyRequest } from "fastify";
import pg from "pg";
import Type from "typebox";
import type { Config } from "./config.ts";
import { hashPassword, NOBODY, passwordMatches } from "./passwords.ts";
import { sync } from "./sync.ts";

pg.types.setTypeParser(pg.types.builtins.INT8, Number); // revs and times stay far below 2^53

const digest = (token: string) => createHash("sha256").update(token).digest();
const refuse = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

/** Builds the server without listening, so tests can call it directly. */
export async function buildApp(config: Config) {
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

  const open = async (userId: string, email: string): Promise<Session> => {
    const token = randomBytes(32).toString("base64url");
    await db.query("INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)", [digest(token), userId]);
    return { token, userId, email };
  };
  /** Whose phone is asking. */
  const user = async (request: FastifyRequest): Promise<string> => {
    const token = /^Bearer (\S{20,100})$/.exec(request.headers.authorization ?? "")?.[1];
    const { rows } = token ? await db.query<{ user_id: string }>("UPDATE sessions SET used_at = now() WHERE token_hash = $1 RETURNING user_id", [digest(token)]) : { rows: [] };
    if (!rows[0]) throw refuse(401, "Sign in again to back up your notes.");
    return rows[0].user_id;
  };
  const check = async ({ email, password }: Credentials): Promise<{ id: string; email: string }> => {
    const { rows: [found] } = await db.query<{ id: string; email: string; password: string }>("SELECT id, email, password FROM users WHERE email = $1", [email.toLowerCase()]);
    const right = await passwordMatches(password, found?.password ?? NOBODY);
    if (!found || !right) throw refuse(401, "The email or the password is not right.");
    return found;
  };

  app.get("/health/live", async () => ({ status: "ok" }));
  app.get("/health/ready", async () => { await db.query("SELECT 1"); return { status: "ok" }; });

  app.post("/v1/account", { config: seldom, schema: { body: Credentials, response: { 201: Session, "4xx": ApiError } } }, async (request, reply) => {
    const email = request.body.email.toLowerCase();
    const { rows: [made] } = await db.query<{ id: string }>("INSERT INTO users (email, password) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id", [email, await hashPassword(request.body.password)]);
    if (!made) throw refuse(409, "There is already an account with this email. Sign in instead.");
    return reply.code(201).send(await open(made.id, email));
  });
  app.post("/v1/session", { config: seldom, schema: { body: Credentials, response: { 200: Session, "4xx": ApiError } } }, async (request) => {
    const found = await check(request.body);
    return open(found.id, found.email);
  });
  app.post("/v1/session/end", { schema: { response: { 200: Type.Object({}), "4xx": ApiError } } }, async (request) => {
    const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
    if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [digest(token)]);
    return {};
  });
  /** For good, with every note: the password is asked for again. */
  app.post("/v1/account/delete", { config: seldom, schema: { body: Credentials, response: { 200: Type.Object({}), "4xx": ApiError } } }, async (request) => {
    await db.query("DELETE FROM users WHERE id = $1", [(await check(request.body)).id]);
    return {};
  });
  app.post("/v1/sync", { schema: { body: SyncRequest, response: { 200: SyncReply, "4xx": ApiError } } }, async (request) => sync(db, await user(request), request.body));
  return app;
}
