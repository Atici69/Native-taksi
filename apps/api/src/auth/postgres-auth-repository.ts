import { createHmac, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { createOtpChallenge, verifyOtpChallenge } from "./otp.js";
import { hashSessionToken, issueSessionTokens } from "./session.js";
import type { PlatformRole } from "../access/authorization.js";

export interface OtpChallengeReceipt {
  challengeId: string;
  expiresAt: Date;
}

export interface AuthenticatedUser {
  userId: string;
  phoneE164: string;
  preferredLanguage: "tr" | "en" | "ar";
  roles: PlatformRole[];
}

export interface AuthSessionReceipt extends AuthenticatedUser {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

export type OtpLoginResult =
  | { status: "verified"; session: AuthSessionReceipt }
  | { status: "invalid" | "expired" | "locked" | "consumed" };

function rateLimitSubjectHash(secret: string, subject: string): string {
  if (secret.length < 32) throw new Error("OTP HMAC secret must contain at least 32 characters.");
  return createHmac("sha256", secret).update(subject).digest("hex");
}

async function incrementRateLimit(
  client: PoolClient,
  subjectHash: string,
  action: string,
  windowStartedAt: Date,
  maximum: number,
): Promise<void> {
  const result = await client.query(
    "INSERT INTO auth_otp_rate_limits (subject_hash, action, window_started_at, request_count, updated_at) VALUES ($1, $2, $3, 1, now()) ON CONFLICT (subject_hash, action, window_started_at) DO UPDATE SET request_count = auth_otp_rate_limits.request_count + 1, updated_at = now() WHERE auth_otp_rate_limits.request_count < $4 RETURNING request_count",
    [subjectHash, action, windowStartedAt, maximum],
  );
  if (result.rowCount !== 1) throw new Error("Too many authentication attempts. Try again later.");
}

export class PostgresAuthRepository {
  constructor(private readonly pool: Pool) {}

  async createOtpChallenge(input: {
    phoneE164: string;
    code: string;
    hmacSecret: string;
    ipAddress: string;
    now: Date;
  }): Promise<OtpChallengeReceipt> {
    if (!input.ipAddress.trim() || input.ipAddress.length > 64) throw new TypeError("A valid client IP address is required.");
    const challengeId = randomUUID();
    const challenge = createOtpChallenge({
      id: challengeId,
      phoneE164: input.phoneE164,
      code: input.code,
      secret: input.hmacSecret,
      now: input.now,
      ttlSeconds: 300,
      maxAttempts: 5,
    });
    const windowMs = 15 * 60 * 1000;
    const windowStartedAt = new Date(Math.floor(input.now.getTime() / windowMs) * windowMs);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await incrementRateLimit(
        client,
        rateLimitSubjectHash(input.hmacSecret, `phone:${input.phoneE164}`),
        "otp_request_phone",
        windowStartedAt,
        5,
      );
      await incrementRateLimit(
        client,
        rateLimitSubjectHash(input.hmacSecret, `ip:${input.ipAddress}`),
        "otp_request_ip",
        windowStartedAt,
        20,
      );
      await client.query(
        "INSERT INTO auth_otp_challenges (id, phone_e164, code_hmac, expires_at, attempts, max_attempts, created_at) VALUES ($1, $2, $3, $4, 0, 5, $5)",
        [challenge.id, challenge.phoneE164, challenge.codeHash, challenge.expiresAt, input.now],
      );
      await client.query("COMMIT");
      return { challengeId, expiresAt: challenge.expiresAt };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async invalidateOtpChallenge(challengeId: string, now: Date): Promise<void> {
    await this.pool.query(
      "UPDATE auth_otp_challenges SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL",
      [challengeId, now],
    );
  }

  async verifyOtpAndCreateSession(input: {
    challengeId: string;
    phoneE164: string;
    code: string;
    hmacSecret: string;
    ipAddress: string;
    now: Date;
  }): Promise<OtpLoginResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (!input.ipAddress.trim() || input.ipAddress.length > 64) throw new TypeError("A valid client IP address is required.");
      const windowMs = 15 * 60 * 1000;
      const windowStartedAt = new Date(Math.floor(input.now.getTime() / windowMs) * windowMs);
      await incrementRateLimit(client, rateLimitSubjectHash(input.hmacSecret, `phone:${input.phoneE164}`), "otp_verify_phone", windowStartedAt, 10);
      await incrementRateLimit(client, rateLimitSubjectHash(input.hmacSecret, `ip:${input.ipAddress}`), "otp_verify_ip", windowStartedAt, 30);
      const challengeResult = await client.query<{
        id: string;
        phone_e164: string;
        code_hmac: string;
        expires_at: Date;
        attempts: number;
        max_attempts: number;
        consumed_at: Date | null;
      }>(
        "SELECT id::text, phone_e164, code_hmac, expires_at, attempts, max_attempts, consumed_at FROM auth_otp_challenges WHERE id = $1 AND phone_e164 = $2 FOR UPDATE",
        [input.challengeId, input.phoneE164],
      );
      const row = challengeResult.rows[0];
      if (!row) {
        // Preserve the phone/IP rate-limit counters even when the challenge ID
        // does not exist; rolling back here would let invalid IDs bypass limits.
        await client.query("COMMIT");
        return { status: "invalid" };
      }

      const verification = verifyOtpChallenge({
        id: row.id,
        phoneE164: row.phone_e164,
        codeHash: row.code_hmac,
        expiresAt: row.expires_at,
        attempts: row.attempts,
        maxAttempts: row.max_attempts,
        ...(row.consumed_at ? { consumedAt: row.consumed_at } : {}),
      }, input.code, input.hmacSecret, input.now);

      if (verification.status !== "verified") {
        await client.query(
          "UPDATE auth_otp_challenges SET attempts = $2 WHERE id = $1",
          [row.id, verification.challenge.attempts],
        );
        await client.query("COMMIT");
        return { status: verification.status };
      }

      await client.query(
        "UPDATE auth_otp_challenges SET attempts = $2, consumed_at = $3 WHERE id = $1 AND consumed_at IS NULL",
        [row.id, verification.challenge.attempts, input.now],
      );

      const userResult = await client.query<{
        id: string;
        phone_e164: string;
        preferred_language: "tr" | "en" | "ar";
        is_active: boolean;
      }>(
        "INSERT INTO app_users (phone_e164, phone_verified_at) VALUES ($1, $2) ON CONFLICT (phone_e164) DO UPDATE SET phone_verified_at = COALESCE(app_users.phone_verified_at, EXCLUDED.phone_verified_at), updated_at = now() WHERE app_users.is_active = true RETURNING id::text, phone_e164, preferred_language, is_active",
        [input.phoneE164, input.now],
      );
      const user = userResult.rows[0];
      if (!user || !user.is_active) throw new Error("User account is inactive.");

      await client.query(
        "INSERT INTO user_roles (user_id, role) VALUES ($1, 'passenger') ON CONFLICT (user_id, role) DO NOTHING",
        [user.id],
      );

      const roleResult = await client.query<{ role: PlatformRole }>(
        "SELECT role::text AS role FROM user_roles WHERE user_id = $1 ORDER BY role",
        [user.id],
      );
      const tokens = issueSessionTokens(input.now);
      const familyId = randomUUID();
      await client.query(
        "INSERT INTO user_sessions (session_family_id, user_id, token_type, token_hash, expires_at) VALUES ($1, $2, 'access', $3, $4), ($1, $2, 'refresh', $5, $6)",
        [familyId, user.id, tokens.accessTokenHash, tokens.accessExpiresAt, tokens.refreshTokenHash, tokens.refreshExpiresAt],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1, 'auth.otp_verified', 'user', $1, jsonb_build_object('method', 'phone_otp'))",
        [user.id],
      );
      await client.query("COMMIT");

      return {
        status: "verified",
        session: {
          userId: user.id,
          phoneE164: user.phone_e164,
          preferredLanguage: user.preferred_language,
          roles: roleResult.rows.map((role) => role.role),
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          accessExpiresAt: tokens.accessExpiresAt,
          refreshExpiresAt: tokens.refreshExpiresAt,
        },
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async rotateRefreshToken(refreshToken: string, now: Date): Promise<AuthSessionReceipt> {
    const oldHash = hashSessionToken(refreshToken);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{
        id: string;
        session_family_id: string;
        user_id: string;
        phone_e164: string;
        preferred_language: "tr" | "en" | "ar";
        is_active: boolean;
      }>(
        "SELECT s.id::text, s.session_family_id::text, u.id::text AS user_id, u.phone_e164, u.preferred_language, u.is_active FROM user_sessions s JOIN app_users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.token_type = 'refresh' AND s.revoked_at IS NULL AND s.expires_at > $2 AND u.is_active = true FOR UPDATE OF s, u",
        [oldHash, now],
      );
      const old = result.rows[0];
      if (!old) throw new Error("Refresh token is invalid, expired or revoked.");

      const tokens = issueSessionTokens(now);
      await client.query(
        "UPDATE user_sessions SET revoked_at = $2, replaced_by_token_hash = $3 WHERE id = $1 AND revoked_at IS NULL",
        [old.id, now, tokens.refreshTokenHash],
      );
      await client.query(
        "UPDATE user_sessions SET revoked_at = $2 WHERE session_family_id = $1 AND token_type = 'access' AND revoked_at IS NULL",
        [old.session_family_id, now],
      );
      await client.query(
        "INSERT INTO user_sessions (session_family_id, user_id, token_type, token_hash, expires_at) VALUES ($1, $2, 'access', $3, $4), ($1, $2, 'refresh', $5, $6)",
        [old.session_family_id, old.user_id, tokens.accessTokenHash, tokens.accessExpiresAt, tokens.refreshTokenHash, tokens.refreshExpiresAt],
      );
      const roles = await client.query<{ role: PlatformRole }>(
        "SELECT role::text AS role FROM user_roles WHERE user_id = $1 ORDER BY role",
        [old.user_id],
      );
      await client.query("COMMIT");
      return {
        userId: old.user_id,
        phoneE164: old.phone_e164,
        preferredLanguage: old.preferred_language,
        roles: roles.rows.map((role) => role.role),
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        accessExpiresAt: tokens.accessExpiresAt,
        refreshExpiresAt: tokens.refreshExpiresAt,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async authenticateAccessToken(accessToken: string, now: Date): Promise<AuthenticatedUser | null> {
    const tokenHash = hashSessionToken(accessToken);
    const result = await this.pool.query<{
      user_id: string;
      phone_e164: string;
      preferred_language: "tr" | "en" | "ar";
      role: PlatformRole;
    }>(
      "SELECT u.id::text AS user_id, u.phone_e164, u.preferred_language, ur.role::text AS role FROM user_sessions s JOIN app_users u ON u.id = s.user_id JOIN user_roles ur ON ur.user_id = u.id WHERE s.token_hash = $1 AND s.token_type = 'access' AND s.revoked_at IS NULL AND s.expires_at > $2 AND u.is_active = true",
      [tokenHash, now],
    );
    const first = result.rows[0];
    if (!first) return null;
    return {
      userId: first.user_id,
      phoneE164: first.phone_e164,
      preferredLanguage: first.preferred_language,
      roles: [...new Set(result.rows.map((row) => row.role))],
    };
  }

  async revokeSession(token: string, now: Date): Promise<void> {
    const tokenHash = hashSessionToken(token);
    await this.pool.query(
      "UPDATE user_sessions SET revoked_at = $2 WHERE session_family_id = (SELECT session_family_id FROM user_sessions WHERE token_hash = $1) AND revoked_at IS NULL",
      [tokenHash, now],
    );
  }
  /**
   * Removes expired OTP challenges and old rate-limit buckets.
   * The one-day grace period keeps recent authentication diagnostics available
   * while preventing these high-churn tables from growing indefinitely.
   */
  async cleanupExpiredOtpData(now: Date): Promise<{
    challengesDeleted: number;
    rateLimitBucketsDeleted: number;
  }> {
    if (!Number.isFinite(now.getTime())) throw new TypeError("Cleanup timestamp is invalid.");
    const retentionCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const challenges = await this.pool.query(
      "DELETE FROM auth_otp_challenges WHERE expires_at < $1",
      [retentionCutoff],
    );
    const buckets = await this.pool.query(
      "DELETE FROM auth_otp_rate_limits WHERE window_started_at < $1",
      [retentionCutoff],
    );
    return {
      challengesDeleted: challenges.rowCount ?? 0,
      rateLimitBucketsDeleted: buckets.rowCount ?? 0,
    };
  }

}
