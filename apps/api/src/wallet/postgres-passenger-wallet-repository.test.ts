import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { PostgresPassengerWalletRepository } from "./postgres-passenger-wallet-repository.js";

function fakePool(options: { balance?: string; entries?: Array<Record<string, unknown>> } = {}) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const pool = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("wallet_account_balances")) {
        return { rows: [{ balance_minor: options.balance ?? "12345" }], rowCount: 1 };
      }
      if (sql.includes("FROM wallet_accounts a")) {
        return { rows: options.entries ?? [{
          entry_id: "entry-1",
          journal_id: "journal-1",
          event_type: "wallet.top_up",
          external_reference: "PAYMENT-1",
          direction: "credit",
          amount_minor: "5000",
          currency: "TRY",
          created_at: new Date("2026-12-18T10:00:00.000Z"),
        }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("passenger wallet balance is returned in integer kuruş", async () => {
  const { pool, calls } = fakePool({ balance: "12345" });
  const balance = await new PostgresPassengerWalletRepository(pool).getBalance("passenger-1");
  assert.equal(balance, 12345);
  assert.equal(calls[0]?.params?.[0], "passenger-1");
  assert.ok(calls[0]?.sql.includes("passenger_available"));
});

test("passenger wallet history is scoped to the authenticated passenger account", async () => {
  const { pool, calls } = fakePool();
  const entries = await new PostgresPassengerWalletRepository(pool).getLedgerHistory("passenger-1", 5);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.amountMinor, 5000);
  assert.equal(entries[0]?.direction, "credit");
  assert.equal(calls[0]?.params?.[0], "passenger-1");
  assert.equal(calls[0]?.params?.[1], 5);
  assert.ok(calls[0]?.sql.includes("passenger_available"));
});

test("passenger wallet rejects invalid balances, amounts and limits", async () => {
  const invalidBalance = fakePool({ balance: "-1" });
  await assert.rejects(new PostgresPassengerWalletRepository(invalidBalance.pool).getBalance("passenger-1"), RangeError);
  const invalidAmount = fakePool({ entries: [{
    entry_id: "entry-1",
    journal_id: "journal-1",
    event_type: "wallet.top_up",
    external_reference: null,
    direction: "credit",
    amount_minor: "0",
    currency: "TRY",
    created_at: new Date(),
  }] });
  await assert.rejects(new PostgresPassengerWalletRepository(invalidAmount.pool).getLedgerHistory("passenger-1"), RangeError);
  await assert.rejects(new PostgresPassengerWalletRepository(invalidAmount.pool).getLedgerHistory("passenger-1", 0), TypeError);
});
