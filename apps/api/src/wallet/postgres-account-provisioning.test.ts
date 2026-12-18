import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresWalletAccountProvisioningRepository } from "./postgres-account-provisioning.js";

function fakePool(roles: string[], existing = false) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("SELECT ur.role::text AS role")) {
        return { rows: roles.map((role) => ({ role })), rowCount: roles.length };
      }
      if (sql.includes("INSERT INTO wallet_accounts")) {
        return existing
          ? { rows: [], rowCount: 0 }
          : { rows: [{ id: "wallet-1", account_kind: params?.[1] }], rowCount: 1 };
      }
      if (sql.includes("SELECT id::text, account_kind::text FROM wallet_accounts")) {
        return { rows: [{ id: "wallet-existing", account_kind: params?.[1] }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return { pool: { connect: async () => client } as unknown as Pool, calls };
}

test("approved driver receives only a driver wallet account", async () => {
  const { pool } = fakePool(["driver"]);
  const accounts = await new PostgresWalletAccountProvisioningRepository(pool).ensureOwnWalletAccounts("driver-1");
  assert.deepEqual(accounts.map((account) => account.accountKind), ["driver_available"]);
});

test("passenger receives a separate passenger wallet account", async () => {
  const { pool, calls } = fakePool(["passenger"]);
  const accounts = await new PostgresWalletAccountProvisioningRepository(pool).ensureOwnWalletAccounts("passenger-1");
  assert.deepEqual(accounts.map((account) => account.accountKind), ["passenger_available"]);
  assert.ok(calls.some((call) => call.sql.includes("ur.role = 'passenger'")));
});

test("dealer receives only a dealer clearing account", async () => {
  const { pool } = fakePool(["dealer"]);
  const accounts = await new PostgresWalletAccountProvisioningRepository(pool).ensureOwnWalletAccounts("dealer-1");
  assert.deepEqual(accounts.map((account) => account.accountKind), ["dealer_clearing"]);
});

test("a user with both roles receives both accounts idempotently", async () => {
  const { pool } = fakePool(["dealer", "driver"]);
  const accounts = await new PostgresWalletAccountProvisioningRepository(pool).ensureOwnWalletAccounts("multi-role-1");
  assert.deepEqual(accounts.map((account) => account.accountKind), ["driver_available", "dealer_clearing"]);
});

test("users without an approved driver or dealer role cannot provision wallets", async () => {
  const { pool } = fakePool(["passenger"]);
  await assert.rejects(
    new PostgresWalletAccountProvisioningRepository(pool).ensureOwnWalletAccounts("passenger-1"),
    /Only a passenger, approved driver or dealer/,
  );
});
