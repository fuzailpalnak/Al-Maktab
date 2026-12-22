import { buildApp } from "./app.ts";
import { config } from "./config.ts";

const app = await buildApp(config);

// Finish the requests in progress, then close the database pool.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info(`${signal}: closing`);
    app.close().then(() => process.exit(0), () => process.exit(1));
  });
}

await app.listen({ host: config.host, port: config.port });
