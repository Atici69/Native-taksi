import { Pool } from "pg";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const pool = config.DATABASE_URL
  ? new Pool({ connectionString: config.DATABASE_URL, max: 10, connectionTimeoutMillis: 5_000 })
  : undefined;

const app = await buildApp({ config, ...(pool ? { pool } : {}) });

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.error(error);
  await pool?.end();
  process.exit(1);
}

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "Shutting down TAG Taksi API");
  await app.close();
  await pool?.end();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));