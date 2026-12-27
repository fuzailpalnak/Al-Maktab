import { buildApp } from "./app.ts";
import { config } from "./config.ts";

const app = await buildApp(config);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void app.close().then(() => process.exit(0)));
await app.listen({ host: config.host, port: config.port });
