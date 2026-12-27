import pg from "pg";
import type { Config } from "../config.ts";

// Ids are bigint; ours stay far below 2^53, so read them as numbers.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export function createPool(config: Config): pg.Pool {
  return new pg.Pool({
    connectionString: config.databaseUrl,
    max: config.dbPoolMax,
    connectionTimeoutMillis: 10_000,
    statement_timeout: config.dbStatementTimeoutMs,
    application_name: "almaktab-api",
  });
}
