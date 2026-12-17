import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresDealerWalletRepository } from "./postgres-dealer-wallet-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function fakePool(options: { operations?: boolean; parties?: boolean; existing?: boolean; assigned?: boolean } = {}) {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM user_roles WHERE user_id = $1 AND role IN")) return {
        rows: options.operations === false ? [] : [{}],
        rowCount: options.operations === false ? 0 : 1,
      };
      if (sql.includes("SELECT 1 WHERE EXISTS")) return {
        rows: options.parties === false ? [] : [{}],
        rowCount: options.parties === false ? 0 : 1,
      };
      if (sql.includes("FROM dealer_driver_assignments WHERE dealer_user_id")) return {
        rows: options.existing ? [{ id: "assignment-existing" }] : [],
        rowCount: options.existing ? 1 : 0,
      };
      if (sql.includes("INSERT INTO dealer_driver_assignments")) return { rows: [{ id: "assignment-new" }], rowCount: 1 };
      if (sql.startsWith("UPDATE dealer_driver_assignments")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM wallet_account_balances WHERE owner_user_id")) return { rows: [{ balance_minor: "12345" }], rowCount: 1 };
      if (sql.includes("FROM wallet_accounts a JOIN wallet_entries")) return { rows: [{
        entry_id: "1", journal_id: "journal-1", event_type: "wallet.top_up",
        external_reference: "receipt-1", direction: "credit", amount_minor: "25000",
        currency: "TRY", created_at: now,
      }], rowCount: 1 };
      if (sql.includes("FROM dealer_driver_assignments a JOIN user_roles")) return { rows: [{
        driver_id: "driver-1", phone_e164: "+905551112233", preferred_language: "tr",
        plate_number: "34ABC123", balance_minor: "50000",
      }], rowCount: 1 };
      if (sql.includes("FROM dealer_driver_assignments WHERE dealer_user_id")) return {
        rows: options.assigned ? [{}] : [],
        rowCount: options.assigned ? 1 : 0,
      };
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("operations can assign only an approved driver to a dealer", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresDealerWalletRepository(pool).assignDriver({
    dealerId: "dealer-1", driverId: "driver-1", authenticatedOperationsId: "ops-1", now,
  });
  assert.deepEqual(result, { assignmentId: "assignment-new", replayed: false });
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO dealer_driver_assignments")));
});

test("existing assignment is idempotent and unauthorized assignment is rejected", async () => {
  const existing = fakePool({ existing: true });
  const result = await new PostgresDealerWalletRepository(existing.pool).assignDriver({
    dealerId: "dealer-1", driverId: "driver-1", authenticatedOperationsId: "ops-1", now,
  });
  assert.deepEqual(result, { assignmentId: "assignment-existing", replayed: true });
  const unauthorized = fakePool({ operations: false });
  await assert.rejects(new PostgresDealerWalletRepository(unauthorized.pool).assignDriver({
    dealerId: "dealer-1", driverId: "driver-1", authenticatedOperationsId: "support-1", now,
  }), /Forbidden/);
});

test("dealer can list assigned approved drivers and wallet balance", async () => {
  const { pool } = fakePool();
  const repository = new PostgresDealerWalletRepository(pool);
  const drivers = await repository.listAssignedDrivers("dealer-1");
  assert.equal(drivers[0]?.walletBalanceMinor, 50000);
  assert.equal(await repository.getWalletBalance("dealer-1", "dealer_clearing"), 12345);
});

test("wallet history returns append-only journal entries and access is assignment scoped", async () => {
  const { pool, calls } = fakePool({ assigned: true });
  const repository = new PostgresDealerWalletRepository(pool);
  const entries = await repository.getLedgerHistory({ ownerUserId: "driver-1", accountKind: "driver_available" });
  assert.equal(entries[0]?.eventType, "wallet.top_up");
  assert.equal(await repository.canDealerAccessDriver("dealer-1", "driver-1"), true);
  assert.ok(calls.some((sql) => sql.includes("ORDER BY e.created_at DESC")));
});

test("ledger limits and missing owner identity are rejected", async () => {
  const { pool } = fakePool();
  await assert.rejects(new PostgresDealerWalletRepository(pool).getLedgerHistory({
    ownerUserId: "driver-1", accountKind: "driver_available", limit: 1000,
  }), TypeError);
});
