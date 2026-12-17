import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresRideMessagingRepository } from "./postgres-ride-messaging-repository.js";
import type { TranslationProvider } from "./translation-provider.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const input = {
  rideId: "ride-1",
  authenticatedSenderId: "passenger-1",
  body: "Merhaba, geliyorum.",
  idempotencyKey: "message-001",
  now,
};

function fakePool(options: {
  participant?: boolean;
  existing?: boolean;
  rateAllowed?: boolean;
  sameLanguage?: boolean;
  translationStatus?: "pending" | "ready" | "failed";
} = {}) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("FROM rides WHERE id = $1 AND status")) {
        return options.participant === false
          ? { rows: [], rowCount: 0 }
          : { rows: [{ passenger_user_id: "passenger-1", driver_user_id: "driver-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM ride_messages m JOIN app_users recipient")) {
        return options.existing
          ? { rows: [{
              id: "message-existing",
              recipient_user_id: "driver-1",
              body: input.body,
              source_language: "tr",
              target_language: "en",
              created_at: now,
            }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (sql.includes("SELECT sender.preferred_language")) {
        return { rows: [{
          sender_language: "tr",
          recipient_language: options.sameLanguage ? "tr" : "en",
        }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO ride_message_rate_limits")) {
        return { rows: options.rateAllowed === false ? [] : [{}], rowCount: options.rateAllowed === false ? 0 : 1 };
      }
      if (sql.includes("INSERT INTO ride_messages")) return { rows: [{ id: "message-new", created_at: now }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("SELECT translated_body, status::text")) {
        return { rows: [{
          translated_body: options.translationStatus === "ready" ? "Hello, I am coming." : null,
          translation_status: options.translationStatus ?? "pending",
        }], rowCount: 1 };
      }
      if (sql.includes("FROM ride_messages m JOIN app_users u")) {
        return { rows: [{
          id: "message-new",
          ride_id: "ride-1",
          sender_user_id: "passenger-1",
          recipient_user_id: "driver-1",
          body: input.body,
          source_language: "tr",
          target_language: "en",
          translated_body: "Hello, I am coming.",
          translation_status: "ready",
          preferred_language: "en",
          created_at: now,
        }], rowCount: 1 };
      }
      if (sql.includes("FROM rides WHERE id = $1 AND (passenger_user_id")) {
        return { rows: [{}], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

const translator: TranslationProvider = {
  translate: async () => ({ translatedText: "Hello, I am coming.", providerId: "approved-translation-provider" }),
};

test("ride participant sends a message and translation is stored for recipient language", async () => {
  const { pool, calls } = fakePool({ translationStatus: "ready" });
  const result = await new PostgresRideMessagingRepository(pool).sendMessage({ ...input, translator });
  assert.equal(result.originalBody, input.body);
  assert.equal(result.displayedBody, "Hello, I am coming.");
  assert.equal(result.translationStatus, "ready");
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO ride_messages")));
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO notification_outbox")));
});

test("same-language messages do not require an external translation provider", async () => {
  const { pool, calls } = fakePool({ sameLanguage: true, translationStatus: "ready" });
  const result = await new PostgresRideMessagingRepository(pool).sendMessage(input);
  assert.equal(result.sourceLanguage, "tr");
  assert.equal(result.targetLanguage, "tr");
  assert.ok(calls.some((call) => call.sql.includes("'identity'")));
});

test("message translation remains pending when no provider is configured", async () => {
  const { pool } = fakePool({ translationStatus: "pending" });
  const result = await new PostgresRideMessagingRepository(pool).sendMessage(input);
  assert.equal(result.displayedBody, input.body);
  assert.equal(result.translationStatus, "pending");
});

test("message idempotency replays the same message and preserves recipient language", async () => {
  const { pool, calls } = fakePool({ existing: true, translationStatus: "ready" });
  const result = await new PostgresRideMessagingRepository(pool).sendMessage(input);
  assert.equal(result.id, "message-existing");
  assert.equal(result.targetLanguage, "en");
  assert.ok(!calls.some((call) => call.sql.includes("INSERT INTO ride_messages")));
});

test("nonparticipants and rate-limited senders cannot send ride messages", async () => {
  const nonparticipant = fakePool({ participant: false });
  await assert.rejects(new PostgresRideMessagingRepository(nonparticipant.pool).sendMessage(input), /active assigned ride/);
  const limited = fakePool({ rateAllowed: false });
  await assert.rejects(new PostgresRideMessagingRepository(limited.pool).sendMessage(input), /rate limit/);
});

test("only ride participants can read message history", async () => {
  const { pool, calls } = fakePool();
  const messages = await new PostgresRideMessagingRepository(pool).getMessages({
    rideId: "ride-1",
    authenticatedUserId: "passenger-1",
  });
  assert.equal(messages[0]?.displayedBody, "Hello, I am coming.");
  assert.ok(calls.some((call) => call.sql.includes("WHERE id = $1 AND (passenger_user_id")));
});
