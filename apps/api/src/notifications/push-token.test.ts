import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { PostgresNotificationRepository } from "./postgres-notification-repository.js";

function fakePool() {
  const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const pool = {
    query: async (sql: string, values?: unknown[]) => {
      calls.push({ sql, values });
      return { rows: [], rowCount: sql.startsWith("UPDATE") ? 1 : 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("push token registration is scoped to authenticated user and reactivates token", async () => {
  const { pool, calls } = fakePool();
  await new PostgresNotificationRepository(pool).registerDeviceToken({
    userId: "user-1",
    platform: "android",
    token: "x".repeat(64),
    now: new Date("2026-12-18T10:00:00Z"),
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0]?.sql.includes("ON CONFLICT (token) DO UPDATE"));
  assert.ok(calls[0]?.sql.includes("revoked_at = NULL"));
  assert.equal(calls[0]?.values?.[0], "user-1");
});

test("push token revocation cannot revoke another user's token", async () => {
  const { pool, calls } = fakePool();
  const revoked = await new PostgresNotificationRepository(pool).revokeDeviceToken({
    userId: "user-1",
    token: "x".repeat(64),
    now: new Date("2026-12-18T10:00:00Z"),
  });
  assert.equal(revoked, true);
  assert.ok(calls[0]?.sql.includes("WHERE user_id = $1 AND token = $2 AND revoked_at IS NULL"));
});

test("invalid push token data is rejected before database access", async () => {
  const { pool, calls } = fakePool();
  const repository = new PostgresNotificationRepository(pool);
  await assert.rejects(repository.registerDeviceToken({
    userId: "user-1",
    platform: "android",
    token: "short",
    now: new Date(),
  }), TypeError);
  assert.equal(calls.length, 0);
});
