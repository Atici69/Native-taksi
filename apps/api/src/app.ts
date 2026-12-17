import Fastify, { type FastifyInstance } from "fastify";
import helmet from "@fastify/helmet";
import { Pool } from "pg";
import type { AppConfig } from "./config.js";
import { registerAuthRoutes, type AuthRouteDependencies } from "./auth/routes.js";
import { registerProtectedRoutes, type ProtectedRouteDependencies } from "./routes/protected-routes.js";

export interface AppDependencies {
  config: AppConfig;
  pool?: Pool;
  auth?: AuthRouteDependencies;
  protectedRoutes?: ProtectedRouteDependencies;
}

export async function buildApp({ config, pool, auth, protectedRoutes }: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV !== "test",
    trustProxy: false,
    bodyLimit: 1_048_576,
  });

  await app.register(helmet);


  if (auth) await registerAuthRoutes(app, auth);
  if (protectedRoutes) await registerProtectedRoutes(app, protectedRoutes);

  app.get("/health/live", async () => ({
    status: "ok",
    service: "tag-taksi-api",
  }));

  app.get("/health/ready", async (_request, reply) => {
    if (!pool) {
      return reply.code(503).send({ status: "not_ready", dependency: "database" });
    }
    try {
      await pool.query("SELECT 1");
      return { status: "ready", dependencies: { database: "ok" } };
    } catch {
      return reply.code(503).send({
        status: "not_ready",
        dependencies: { database: "unavailable" },
      });
    }
  });

  return app;
}