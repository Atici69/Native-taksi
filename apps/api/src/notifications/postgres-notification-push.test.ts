import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import type { PushProvider } from "./fcm-push-provider.js";
import { PostgresNotificationRepository } from "./postgres-notification-repository.js";

const now = new Date("2026-12-18T12:00:00.000Z");

function fakePool(options: { devices?: string[] } = {}) {
  const clientCalls: string[] = [];
  const poolCalls: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string) => {
      clientCalls.push(sql);
      if (sql.startsWith("WITH claimed")) {
        return {
          rows: [{
            id: "notification-1",
            idempotency_key: "ride-accepted-1",
            recipient_user_id: "user-1",
            template_key: "ride.accepted",
            language: "tr",
            template_variables: { rideId: "ride-1" },
            attempt_count: 1,
            max_attempts: 8,
          }],
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string, values?: unknown[]) => {
      poolCalls.push({ sql, values });
      if (sql.startsWith("SELECT token")) {
        return { rows: (options.devices ?? ["device-token-1"]).map((token) => ({ token })), rowCount: options.devices?.length ?? 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, clientCalls, poolCalls };
}

test("push worker claims outbox and sends to registered devices", async () => {
  const { pool, clientCalls, poolCalls } = fakePool({ devices: ["device-1", "device-2"] });
  const sent: string[] = [];
  const provider: PushProvider = {
    send: async (message) => {
      sent.push(message.token);
      return { providerId: "fcm", providerMessageId: `message-${sent.length}` };
    },
  };
  const count = await new PostgresNotificationRepository(pool).deliverPushNotifications(now, provider);
  assert.equal(count, 1);
  assert.deepEqual(sent, ["device-1", "device-2"]);
  assert.ok(clientCalls.some((sql) => sql.includes("FOR UPDATE SKIP LOCKED")));
  assert.ok(poolCalls.some((call) => call.sql.includes("status = 'sent'")));
});

test("push worker retries transient provider failure with backoff", async () => {
  const { pool, poolCalls } = fakePool();
  const provider: PushProvider = {
    send: async () => { throw new Error("provider unavailable"); },
  };
  const count = await new PostgresNotificationRepository(pool).deliverPushNotifications(now, provider);
  assert.equal(count, 0);
  const update = poolCalls.find((call) => call.sql.includes("provider_delivery_failed"));
  assert.ok(update);
  assert.equal(update?.values?.[1], "pending");
  assert.equal((update?.values?.[2] as Date).getTime(), now.getTime() + 15_000);
});

test("push worker marks notifications failed when no active device token exists", async () => {
  const { pool, poolCalls } = fakePool({ devices: [] });
  const provider: PushProvider = { send: async () => { throw new Error("must not send"); } };
  const count = await new PostgresNotificationRepository(pool).deliverPushNotifications(now, provider);
  assert.equal(count, 0);
  assert.ok(poolCalls.some((call) => call.sql.includes("no_active_device_tokens")));
});

test("push worker validates batch bounds before claiming", async () => {
  const { pool } = fakePool();
  await assert.rejects(
    new PostgresNotificationRepository(pool).deliverPushNotifications(now, { send: async () => ({ providerId: "fcm", providerMessageId: "x" }) }, 0),
    TypeError,
  );
});
