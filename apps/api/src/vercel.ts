/** The way in on Vercel, which calls this for each request and starts and freezes the process itself. */
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildApp } from "./app.ts";
import { config } from "./config.ts";

const app = await buildApp(config);
await app.ready();
export default (request: IncomingMessage, reply: ServerResponse): void => app.routing(request, reply);
