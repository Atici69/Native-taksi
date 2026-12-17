import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresWalletTopUpRepository } from "./postgres-top-up-repository.js";

function fakePool(row: Record<string, unknown> | null) {
  const client = {
    query: async (sql: string) => {
      if (sql.includes("SELECT j.id::text AS journal_id")) {
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return {
    connect: async () => client,
  } as unknown as Pool;
}

const validTopUp = {
  journal_id: "journal-1",
  event_type: "wallet.top_up",
  entry_count: 2,
  dealer_debit_count: 1,
  driver_credit_count: 1,
  distinct_amount_count: 1,
  dealer_id: "dealer-1",
  driver_id: "driver-1",
  amount_minor: "25000",
  external_reference: "bank-transfer-1",
};

test("top-up idempotency replay accepts only a balanced dealer-to-driver top-up journal", async () => {
  const repository = new PostgresWalletTopUpRepository(fakePool(validTopUp));
  const receipt = await repository.transaction((tx) => tx.findTopUpByIdempotencyKey("retry-1"));
  assert.deepEqual(receipt, {
    journalId: "journal-1",
    dealerId: "dealer-1",
    driverId: "driver-1",
    amountMinor: 25000,
    externalReference: "bank-transfer-1",
  });
});

test("top-up idempotency replay rejects unrelated journal event types", async () => {
  const repository = new PostgresWalletTopUpRepository(fakePool({
    ...validTopUp,
    event_type: "ride.settlement",
  }));
  await assert.rejects(
    repository.transaction((tx) => tx.findTopUpByIdempotencyKey("retry-2")),
    /non-top-up or invalid wallet journal/,
  );
});

test("top-up idempotency replay rejects incomplete or malformed journal entries", async () => {
  const repository = new PostgresWalletTopUpRepository(fakePool({
    ...validTopUp,
    entry_count: 3,
    driver_credit_count: 0,
    distinct_amount_count: 2,
  }));
  await assert.rejects(
    repository.transaction((tx) => tx.findTopUpByIdempotencyKey("retry-3")),
    /non-top-up or invalid wallet journal/,
  );
});
