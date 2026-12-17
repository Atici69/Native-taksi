import Fastify, { type FastifyInstance } from "fastify";
import helmet from "@fastify/helmet";
import { Pool } from "pg";
import type { AppConfig } from "./config.js";
import { registerAuthRoutes, type OtpDeliveryProvider } from "./auth/routes.js";

export interface AppDependencies {
  config: AppConfig;
  pool?: Pool;
  otpDelivery?: OtpDeliveryProvider;
}

export async function buildApp({ config, pool, otpDelivery }: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.NODE_ENV !== "test",
    trustProxy: false,
    bodyLimit: 1_048_576,
  });

  await app.register(helmet);
  await registerAuthRoutes(app, {
    ...(pool ? { pool } : {}),
    ...(config.OTP_HMAC_SECRET ? { otpHmacSecret: config.OTP_HMAC_SECRET } : {}),
    ...(otpDelivery ? { otpDelivery } : {}),
  });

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