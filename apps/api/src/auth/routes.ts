import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AuthService, OtpDeliveryError } from "./auth-service.js";
import { PostgresAuthRepository } from "./postgres-auth-repository.js";

export interface AuthRouteDependencies {
  service: AuthService;
  repository: PostgresAuthRepository;
}

const requestOtpSchema = z.object({
  phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/),
  language: z.enum(["tr", "en", "ar"]).optional(),
}).strict();

const verifyOtpSchema = z.object({
  challengeId: z.string().uuid(),
  phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/),
  code: z.string().regex(/^\d{6}$/),
}).strict();

const refreshSchema = z.object({
  refreshToken: z.string().min(32).max(256),
}).strict();

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(header);
  return match?.[1] ?? null;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  dependencies: AuthRouteDependencies,
): Promise<void> {
  app.post("/v1/auth/otp/request", async (request, reply) => {
    const parsed = requestOtpSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const challenge = await dependencies.service.requestOtp({
        ...parsed.data,
        ipAddress: request.ip,
        now: new Date(),
      });
      return reply.code(202).send({
        challengeId: challenge.challengeId,
        expiresAt: challenge.expiresAt.toISOString(),
      });
    } catch (error) {
      if (error instanceof OtpDeliveryError) {
        return reply.code(503).send({ error: "otp_delivery_unavailable" });
      }
      if (error instanceof Error && error.message.startsWith("Too many")) {
        return reply.code(429).send({ error: "rate_limited" });
      }
      return reply.code(400).send({ error: "otp_request_rejected" });
    }
  });

  app.post("/v1/auth/otp/verify", async (request, reply) => {
    const parsed = verifyOtpSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const result = await dependencies.service.verifyOtp({
        ...parsed.data,
        ipAddress: request.ip,
        now: new Date(),
      });
      if (result.status !== "verified") {
        return reply.code(result.status === "locked" ? 429 : 401).send({
          error: result.status === "locked" ? "challenge_locked" : "otp_not_valid",
        });
      }
      return reply.code(200).send({
        user: {
          id: result.session.userId,
          phoneE164: result.session.phoneE164,
          preferredLanguage: result.session.preferredLanguage,
          roles: result.session.roles,
        },
        tokens: {
          accessToken: result.session.accessToken,
          accessExpiresAt: result.session.accessExpiresAt.toISOString(),
          refreshToken: result.session.refreshToken,
          refreshExpiresAt: result.session.refreshExpiresAt.toISOString(),
          tokenType: "Bearer",
        },
      });
    } catch {
      return reply.code(401).send({ error: "authentication_failed" });
    }
  });

  app.post("/v1/auth/refresh", async (request, reply) => {
    const parsed = refreshSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    try {
      const session = await dependencies.service.refresh(parsed.data.refreshToken, new Date());
      return reply.code(200).send({
        user: {
          id: session.userId,
          phoneE164: session.phoneE164,
          preferredLanguage: session.preferredLanguage,
          roles: session.roles,
        },
        tokens: {
          accessToken: session.accessToken,
          accessExpiresAt: session.accessExpiresAt.toISOString(),
          refreshToken: session.refreshToken,
          refreshExpiresAt: session.refreshExpiresAt.toISOString(),
          tokenType: "Bearer",
        },
      });
    } catch {
      return reply.code(401).send({ error: "refresh_not_valid" });
    }
  });

  app.get("/v1/me", async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    if (!token) return reply.code(401).send({ error: "unauthorized" });
    const user = await dependencies.repository.authenticateAccessToken(token, new Date());
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    return {
      id: user.userId,
      phoneE164: user.phoneE164,
      preferredLanguage: user.preferredLanguage,
      roles: user.roles,
    };
  });

  app.post("/v1/auth/logout", async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    if (!token) return reply.code(401).send({ error: "unauthorized" });
    await dependencies.repository.revokeSession(token, new Date());
    return reply.code(204).send();
  });
}
