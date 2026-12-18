import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { createOtpChallenge } from "./otp.js";
import { PostgresAuthRepository } from "./postgres-auth-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const secret = "test-only-otp-hmac-secret-with-more-than-32-characters";

function fakePool(options: { challenge?: boolean; user?: boolean; rateLimitAllowed?: boolean } = {}) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO auth_otp_rate_limits")) {
        return { rows: options.rateLimitAllowed === false ? [] : [{ request_count: 1 }], rowCount: options.rateLimitAllowed === false ? 0 : 1 };
      }
      if (sql.includes("FROM auth_otp_challenges")) {
        if (options.challenge === false) return { rows: [], rowCount: 0 };
        const challenge = createOtpChallenge({
          id: "challenge-1", phoneE164: "+905551112233", code: "123456", secret, now,
        });
        return { rows: [{
          id: challenge.id,
          phone_e164: challenge.phoneE164,
          code_hmac: challenge.codeHash,
          expires_at: challenge.expiresAt,
          attempts: 0,
          max_attempts: 5,
          consumed_at: null,
        }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO app_users")) {
        return options.user === false
          ? { rows: [], rowCount: 0 }
          : { rows: [{ id: "user-1", phone_e164: "+905551112233", preferred_language: "tr", is_active: true }], rowCount: 1 };
      }
      if (sql.includes("SELECT role::text AS role")) return { rows: [{ role: "passenger" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("SELECT u.id::text AS user_id")) {
        return { rows: [
          { user_id: "user-1", phone_e164: "+905551112233", preferred_language: "tr", role: "passenger" },
          { user_id: "user-1", phone_e164: "+905551112233", preferred_language: "tr", role: "driver" },
        ], rowCount: 2 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("OTP request stores HMAC challenge and applies phone plus IP rate limits", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresAuthRepository(pool).createOtpChallenge({
    phoneE164: "+905551112233", code: "123456", hmacSecret: secret, ipAddress: "203.0.113.8", now,
  });
  assert.ok(result.challengeId);
  assert.equal(result.expiresAt.getTime(), now.getTime() + 300_000);
  assert.equal(calls.filter((call) => call.sql.includes("INSERT INTO auth_otp_rate_limits")).length, 2);
  const insert = calls.find((call) => call.sql.includes("INSERT INTO auth_otp_challenges"));
  assert.ok(insert);
  assert.notEqual(insert.params?.[2], "123456");
});

test("OTP verification creates passenger account and hashed access/refresh sessions", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresAuthRepository(pool).verifyOtpAndCreateSession({
    challengeId: "challenge-1", phoneE164: "+905551112233", code: "123456", hmacSecret: secret, ipAddress: "203.0.113.8", now,
  });
  assert.equal(result.status, "verified");
  if (result.status !== "verified") return;
  assert.equal(result.session.roles.includes("passenger"), true);
  assert.ok(result.session.accessToken);
  const sessions = calls.find((call) => call.sql.includes("INSERT INTO user_sessions"));
  assert.ok(sessions);
  assert.notEqual(sessions.params?.[2], result.session.accessToken);
  assert.notEqual(sessions.params?.[4], result.session.refreshToken);
});

test("wrong OTP does not create a session and increments attempts", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresAuthRepository(pool).verifyOtpAndCreateSession({
    challengeId: "challenge-1", phoneE164: "+905551112233", code: "000000", hmacSecret: secret, ipAddress: "203.0.113.8", now,
  });
  assert.deepEqual(result, { status: "invalid" });
  assert.ok(calls.some((call) => call.sql.includes("UPDATE auth_otp_challenges SET attempts")));
  assert.ok(!calls.some((call) => call.sql.includes("INSERT INTO user_sessions")));
});

test("unknown challenge cannot create a user session", async () => {
  const { pool, calls } = fakePool({ challenge: false });
  const result = await new PostgresAuthRepository(pool).verifyOtpAndCreateSession({
    challengeId: "missing", phoneE164: "+905551112233", code: "123456", hmacSecret: secret, ipAddress: "203.0.113.8", now,
  });
  assert.deepEqual(result, { status: "invalid" });
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
  assert.ok(!calls.some((call) => call.sql === "ROLLBACK"));
  assert.ok(!calls.some((call) => call.sql.includes("INSERT INTO user_sessions")));
});

test("access authentication returns role set and never queries by raw token", async () => {
  const { pool, calls } = fakePool();
  const token = "opaque-access-token-example";
  const result = await new PostgresAuthRepository(pool).authenticateAccessToken(token, now);
  assert.deepEqual(result?.roles.sort(), ["driver", "passenger"]);
  const query = calls.find((call) => call.sql.includes("SELECT u.id::text AS user_id"));
  assert.ok(query);
  assert.notEqual(query.params?.[0], token);
});

test("refresh and logout operations use token hashes", async () => {
  const { pool, calls } = fakePool();
  const repository = new PostgresAuthRepository(pool);
  await repository.revokeSession("opaque-token", now);
  const revoke = calls.find((call) => call.sql.includes("UPDATE user_sessions SET revoked_at"));
  assert.ok(revoke);
  assert.notEqual(revoke.params?.[0], "opaque-token");
});

test("expired OTP challenges and old rate-limit buckets are cleaned after a grace period", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresAuthRepository(pool).cleanupExpiredOtpData(now);
  assert.deepEqual(result, { challengesDeleted: 1, rateLimitBucketsDeleted: 1 });
  const challengeDelete = calls.find((call) => call.sql.includes("DELETE FROM auth_otp_challenges"));
  const rateLimitDelete = calls.find((call) => call.sql.includes("DELETE FROM auth_otp_rate_limits"));
  assert.ok(challengeDelete);
  assert.ok(rateLimitDelete);
  const expectedCutoff = now.getTime() - 24 * 60 * 60 * 1000;
  assert.equal((challengeDelete.params?.[0] as Date).getTime(), expectedCutoff);
  assert.equal((rateLimitDelete.params?.[0] as Date).getTime(), expectedCutoff);
});
