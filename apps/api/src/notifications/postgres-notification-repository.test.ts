import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresNotificationRepository } from "./postgres-notification-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function fakePool() {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.startsWith("WITH claimed")) return { rows: [{ id: "notification-1" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM user_notifications WHERE user_id")) {
        return { rows: [{
          id: "notification-1",
          template_key: "ride.request.new",
          language: "tr",
          template_variables: { rideId: "ride-1" },
          created_at: now,
          read_at: null,
        }], rowCount: 1 };
      }
      return { rows: [], rowCount: sql.startsWith("UPDATE user_notifications") ? 1 : 0 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("in-app outbox messages are claimed and delivered atomically", async () => {
  const { pool, calls } = fakePool();
  const count = await new PostgresNotificationRepository(pool).deliverInAppNotifications(now);
  assert.equal(count, 1);
  assert.ok(calls.some((sql) => sql.includes("FOR UPDATE SKIP LOCKED")));
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO user_notifications")));
  assert.ok(calls.includes("COMMIT"));
});

test("inbox returns only the authenticated user's notifications", async () => {
  const { pool, calls } = fakePool();
  const inbox = await new PostgresNotificationRepository(pool).getInbox("user-1");
  assert.equal(inbox[0]?.templateKey, "ride.request.new");
  assert.ok(calls.some((sql) => sql.includes("WHERE user_id = $1")));
});

test("notification read is scoped to user and notification ID", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresNotificationRepository(pool).markRead("user-1", "notification-1", now);
  assert.equal(result, true);
  assert.ok(calls.some((sql) => sql.includes("WHERE id = $1 AND user_id = $2")));
});

test("invalid inbox limits and worker batch sizes are rejected", async () => {
  const { pool } = fakePool();
  const repository = new PostgresNotificationRepository(pool);
  await assert.rejects(repository.getInbox("user-1", 500), TypeError);
  await assert.rejects(repository.deliverInAppNotifications(now, 1000), TypeError);
});
