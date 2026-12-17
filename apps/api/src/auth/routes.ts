import { createHmac, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { createOtpChallenge, generateOtpCode, verifyOtpChallenge, type OtpChallenge } from "./otp.js";
import { hashSessionToken, issueSessionTokens } from "./session.js";

export interface OtpDeliveryProvider {
  sendCode(phoneE164: string, code: string): Promise<void>;
}

export interface AuthenticatedUser {
  id: string;
  sessionFamilyId: string;
  roles: string[];
}

declare module "fastify" {
  interface FastifyRequest {
    authUser: AuthenticatedUser | null;
  }
}

export interface AuthRouteDependencies {
  pool?: Pool;
  otpHmacSecret?: string;
  otpDelivery?: OtpDeliveryProvider;
}

const requestOtpSchema = z.object({
  phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/),
}).strict();
const verifyOtpSchema = z.object({
  challengeId: z.string().uuid(),
  phoneE164: z.string().regex(/^\+[1-9]\d{7,14}$/),
  code: z.string().regex(/^\d{6}$/),
}).strict();
const refreshSchema = z.object({
  refreshToken: z.string().min(40).max(200),
}).strict();

function hashRateLimitSubject(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

async function applyRateLimit(
  client: PoolClient, secret: string, phoneE164: string, ip: string, now: Date,
  action: "request" | "verify" = "request",
): Promise<boolean> {
  const windowStartedAt = new Date(Math.floor(now.getTime() / 600_000) * 600_000);
  const subjects = [
    { hash: hashRateLimitSubject(secret, `phone:${phoneE164}`), action: action === "request" ? "otp_request_phone" : "otp_verify_phone", limit: action === "request" ? 3 : 10 },
    { hash: hashRateLimitSubject(secret, `ip:${ip}`), action: action === "request" ? "otp_request_ip" : "otp_verify_ip", limit: action === "request" ? 10 : 30 },
  ];
  let allowed = true;
  for (const subject of subjects) {
    const result = await client.query<{ request_count: number }>(
      "INSERT INTO auth_otp_rate_limits (subject_hash, action, window_started_at, request_count) VALUES ($1, $2, $3, 1) ON CONFLICT (subject_hash, action, window_started_at) DO UPDATE SET request_count = auth_otp_rate_limits.request_count + 1, updated_at = now() RETURNING request_count",
      [subject.hash, subject.action, windowStartedAt],
    );
    if ((result.rows[0]?.request_count ?? subject.limit + 1) > subject.limit) allowed = false;
  }
  return allowed;
}

async function authenticate(
  request: FastifyRequest, reply: FastifyReply, pool: Pool,
): Promise<void> {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    await reply.code(401).send({ error: "unauthorized" });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    await reply.code(401).send({ error: "unauthorized" });
    return;
  }
  const result = await pool.query<{
    user_id: string;
    session_family_id: string;
    roles: string[];
  }>(
    "SELECT s.user_id::text AS user_id, s.session_family_id::text AS session_family_id, COALESCE(array_agg(ur.role::text) FILTER (WHERE ur.role IS NOT NULL), ARRAY[]::text[]) AS roles FROM user_sessions s JOIN app_users u ON u.id = s.user_id LEFT JOIN user_roles ur ON ur.user_id = u.id WHERE s.token_hash = $1 AND s.token_type = 'access' AND s.revoked_at IS NULL AND s.expires_at > now() AND u.is_active = true GROUP BY s.user_id, s.session_family_id LIMIT 1",
    [hashSessionToken(token)],
  );
  const row = result.rows[0];
  if (!row) {
    await reply.code(401).send({ error: "unauthorized" });
    return;
  }
  request.authUser = { id: row.user_id, sessionFamilyId: row.session_family_id, roles: row.roles };
}

export async function registerAuthRoutes(
  app: FastifyInstance, dependencies: AuthRouteDependencies,
): Promise<void> {
  app.decorateRequest("authUser", null as AuthenticatedUser | null);
  const { pool, otpHmacSecret, otpDelivery } = dependencies;

  app.post("/v1/auth/otp/request", async (request, reply) => {
    if (!pool || !otpHmacSecret || !otpDelivery) {
      return reply.code(503).send({ error: "otp_delivery_not_configured" });
    }
    const parsed = requestOtpSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    const now = new Date();
    const code = generateOtpCode();
    const challenge = createOtpChallenge({
      id: randomUUID(), phoneE164: parsed.data.phoneE164, code,
      secret: otpHmacSecret, now, ttlSeconds: 300, maxAttempts: 5,
    });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const allowed = await applyRateLimit(client, otpHmacSecret, parsed.data.phoneE164, request.ip, now);
      if (!allowed) {
        await client.query("COMMIT");
        return reply.code(429).send({ error: "otp_rate_limited" });
      }
      await client.query(
        "INSERT INTO auth_otp_challenges (id, phone_e164, code_hmac, expires_at, attempts, max_attempts) VALUES ($1, $2, $3, $4, 0, $5)",
        [challenge.id, challenge.phoneE164, challenge.codeHash, challenge.expiresAt, challenge.maxAttempts],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    try {
      await otpDelivery.sendCode(parsed.data.phoneE164, code);
    } catch {
      await pool.query("UPDATE auth_otp_challenges SET consumed_at = now() WHERE id = $1", [challenge.id]);
      return reply.code(503).send({ error: "otp_delivery_failed" });
    }
    return reply.code(202).send({ challengeId: challenge.id, expiresAt: challenge.expiresAt.toISOString() });
  });

  app.post("/v1/auth/otp/verify", async (request, reply) => {
    if (!pool || !otpHmacSecret) return reply.code(503).send({ error: "auth_not_configured" });
    const parsed = verifyOtpSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rateAllowed = await applyRateLimit(client, otpHmacSecret, parsed.data.phoneE164, request.ip, new Date(), "verify");
      if (!rateAllowed) {
        await client.query("COMMIT");
        return reply.code(429).send({ error: "otp_rate_limited" });
      }
      const selected = await client.query<{
        id: string; phone_e164: string; code_hmac: string; expires_at: Date;
        attempts: number; max_attempts: number; consumed_at: Date | null;
      }>(
        "SELECT id::text, phone_e164, code_hmac, expires_at, attempts, max_attempts, consumed_at FROM auth_otp_challenges WHERE id = $1 AND phone_e164 = $2 FOR UPDATE",
        [parsed.data.challengeId, parsed.data.phoneE164],
      );
      const row = selected.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "invalid_or_expired_code" });
      }
      const challenge: OtpChallenge = {
        id: row.id, phoneE164: row.phone_e164, codeHash: row.code_hmac,
        expiresAt: row.expires_at, attempts: row.attempts, maxAttempts: row.max_attempts,
        ...(row.consumed_at ? { consumedAt: row.consumed_at } : {}),
      };
      const verification = verifyOtpChallenge(challenge, parsed.data.code, otpHmacSecret, new Date());
      await client.query(
        "UPDATE auth_otp_challenges SET attempts = $2, consumed_at = $3 WHERE id = $1",
        [challenge.id, verification.challenge.attempts, verification.challenge.consumedAt ?? null],
      );
      if (verification.status !== "verified") {
        await client.query("COMMIT");
        const statusCode = verification.status === "locked" ? 429 : 400;
        return reply.code(statusCode).send({ error: verification.status === "locked" ? "otp_locked" : "invalid_or_expired_code" });
      }

      const userResult = await client.query<{ id: string; is_active: boolean }>(
        "INSERT INTO app_users (phone_e164, password_hash, preferred_language, phone_verified_at) VALUES ($1, NULL, 'tr', now()) ON CONFLICT (phone_e164) DO UPDATE SET phone_verified_at = COALESCE(app_users.phone_verified_at, now()), updated_at = now() RETURNING id::text, is_active",
        [parsed.data.phoneE164],
      );
      const user = userResult.rows[0];
      if (!user || !user.is_active) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "account_unavailable" });
      }
      await client.query("INSERT INTO user_roles (user_id, role) VALUES ($1, 'passenger') ON CONFLICT DO NOTHING", [user.id]);

      const tokens = issueSessionTokens(new Date());
      const familyId = randomUUID();
      await client.query(
        "INSERT INTO user_sessions (session_family_id, user_id, token_type, token_hash, expires_at) VALUES ($1, $2, 'access', $3, $4), ($1, $2, 'refresh', $5, $6)",
        [familyId, user.id, tokens.accessTokenHash, tokens.accessExpiresAt, tokens.refreshTokenHash, tokens.refreshExpiresAt],
      );
      await client.query("COMMIT");
      return reply.code(200).send({
        userId: user.id, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
        accessExpiresAt: tokens.accessExpiresAt.toISOString(), refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/v1/auth/refresh", async (request, reply) => {
    if (!pool) return reply.code(503).send({ error: "auth_not_configured" });
    const parsed = refreshSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query<{ user_id: string; session_family_id: string; is_active: boolean }>(
        "SELECT s.user_id::text, s.session_family_id::text, u.is_active FROM user_sessions s JOIN app_users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.token_type = 'refresh' AND s.revoked_at IS NULL AND s.expires_at > now() FOR UPDATE OF s, u",
        [hashSessionToken(parsed.data.refreshToken)],
      );
      const session = selected.rows[0];
      if (!session || !session.is_active) {
        await client.query("ROLLBACK");
        return reply.code(401).send({ error: "invalid_refresh_token" });
      }
      await client.query("UPDATE user_sessions SET revoked_at = now() WHERE session_family_id = $1 AND revoked_at IS NULL", [session.session_family_id]);
      const tokens = issueSessionTokens(new Date());
      await client.query(
        "INSERT INTO user_sessions (session_family_id, user_id, token_type, token_hash, expires_at) VALUES ($1, $2, 'access', $3, $4), ($1, $2, 'refresh', $5, $6)",
        [session.session_family_id, session.user_id, tokens.accessTokenHash, tokens.accessExpiresAt, tokens.refreshTokenHash, tokens.refreshExpiresAt],
      );
      await client.query("COMMIT");
      return reply.code(200).send({
        accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
        accessExpiresAt: tokens.accessExpiresAt.toISOString(), refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/v1/me", { preHandler: async (request, reply) => {
    if (!pool) return reply.code(503).send({ error: "auth_not_configured" });
    await authenticate(request, reply, pool);
  } }, async (request, reply) => {
    if (!request.authUser) return reply.code(401).send({ error: "unauthorized" });
    return { userId: request.authUser.id, roles: request.authUser.roles };
  });

  app.post("/v1/auth/logout", { preHandler: async (request, reply) => {
    if (!pool) return reply.code(503).send({ error: "auth_not_configured" });
    await authenticate(request, reply, pool);
  } }, async (request, reply) => {
    if (!pool || !request.authUser) return reply.code(401).send({ error: "unauthorized" });
    await pool.query("UPDATE user_sessions SET revoked_at = now() WHERE session_family_id = $1 AND revoked_at IS NULL", [request.authUser.sessionFamilyId]);
    return reply.code(204).send();
  });
}