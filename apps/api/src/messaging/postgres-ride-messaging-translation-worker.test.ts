import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import type { TranslationProvider } from "./translation-provider.js";
import { PostgresRideMessagingRepository } from "./postgres-ride-messaging-repository.js";

const now = new Date("2026-12-18T12:00:00.000Z");

function fakePool(options: { attemptCount?: number; maxAttempts?: number } = {}) {
  const clientCalls: string[] = [];
  const poolCalls: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string) => {
      clientCalls.push(sql);
      if (sql.startsWith("WITH claimed")) {
        return {
          rows: [{
            id: "translation-1",
            message_id: "message-1",
            target_language: "en",
            source_language: "tr",
            body: "Merhaba",
            attempt_count: options.attemptCount ?? 1,
            max_attempts: options.maxAttempts ?? 5,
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
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, clientCalls, poolCalls };
}

test("translation worker claims queued messages and stores provider result", async () => {
  const { pool, clientCalls, poolCalls } = fakePool();
  let input: unknown;
  const provider: TranslationProvider = {
    translate: async (request) => {
      input = request;
      return { translatedText: "Hello", providerId: "translation-provider" };
    },
  };
  const count = await new PostgresRideMessagingRepository(pool).deliverPendingTranslations(now, provider);
  assert.equal(count, 1);
  assert.deepEqual(input, {
    text: "Merhaba",
    sourceLanguage: "tr",
    targetLanguage: "en",
  });
  assert.ok(clientCalls.some((sql) => sql.includes("FOR UPDATE SKIP LOCKED")));
  assert.ok(poolCalls.some((call) => call.sql.includes("status = 'ready'")));
});

test("translation worker schedules retry after provider failure", async () => {
  const { pool, poolCalls } = fakePool();
  const provider: TranslationProvider = {
    translate: async () => { throw new Error("provider unavailable"); },
  };
  const count = await new PostgresRideMessagingRepository(pool).deliverPendingTranslations(now, provider);
  assert.equal(count, 0);
  const update = poolCalls.find((call) => call.sql.includes("status = 'failed'"));
  assert.ok(update);
  assert.equal((update?.values?.[1] as Date).getTime(), now.getTime() + 15_000);
});

test("translation worker stops retrying after the configured attempt limit", async () => {
  const { pool, poolCalls } = fakePool({ attemptCount: 5, maxAttempts: 5 });
  const provider: TranslationProvider = {
    translate: async () => { throw new Error("provider unavailable"); },
  };
  await new PostgresRideMessagingRepository(pool).deliverPendingTranslations(now, provider);
  const update = poolCalls.find((call) => call.sql.includes("status = 'failed'"));
  assert.ok(update);
  assert.equal((update?.values?.[1] as Date).getTime(), now.getTime() + 3600_000);
});

test("translation worker validates batch bounds", async () => {
  const { pool } = fakePool();
  const provider: TranslationProvider = {
    translate: async () => ({ translatedText: "Hello", providerId: "provider" }),
  };
  await assert.rejects(
    new PostgresRideMessagingRepository(pool).deliverPendingTranslations(now, provider, 0),
    TypeError,
  );
});
