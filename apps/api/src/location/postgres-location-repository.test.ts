import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresDriverLocationRepository } from "./postgres-location-repository.js";

function fakePool(options: {
  eligibilityRows?: number;
  activeRideRows?: number;
  insertRows?: number;
  walletAccountRows?: number;
  walletBalance?: string;
} = {}) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("SELECT 1 FROM driver_presence dp")) {
        return { rows: [{}], rowCount: options.eligibilityRows ?? 1 };
      }
      if (sql.includes("FROM wallet_accounts")) {
        return options.walletAccountRows === 0
          ? { rows: [], rowCount: 0 }
          : { rows: [{ id: "driver-wallet-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM wallet_entries")) {
        return { rows: [{ balance_minor: options.walletBalance ?? "1000" }], rowCount: 1 };
      }
      if (sql.includes("SELECT 1 FROM rides")) {
        return { rows: options.activeRideRows ? [{}] : [], rowCount: options.activeRideRows ?? 0 };
      }
      return { rows: [{}], rowCount: options.insertRows ?? 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

const policy = {
  now: new Date("2026-12-17T12:00:00.000Z"),
  maxAccuracyMeters: 100,
  maxFutureSkewSeconds: 5,
  maxAgeSeconds: 30,
};
const update = {
  latitude: 41.0082,
  longitude: 28.9784,
  accuracyMeters: 8,
  recordedAt: new Date("2026-12-17T11:59:55.000Z"),
};

test("driver can go online only with an active, funded wallet", async () => {
  const { pool, calls } = fakePool();
  await new PostgresDriverLocationRepository(pool).setOnline("driver-1", "vehicle-1");
  const presenceLock = calls.findIndex((call) => call.sql.includes("FROM driver_presence WHERE driver_user_id") && call.sql.includes("FOR UPDATE"));
  const walletLock = calls.findIndex((call) => call.sql.includes("FROM wallet_accounts") && call.sql.includes("FOR UPDATE"));
  assert.ok(presenceLock >= 0 && walletLock > presenceLock, "presence must be locked before wallet to match ride-acceptance lock order");
  assert.ok(calls.some((call) => call.sql.includes("FROM wallet_entries")));
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO driver_presence")));
});

test("driver with zero balance or no provisioned wallet cannot go online", async () => {
  const empty = fakePool({ walletBalance: "0" });
  await assert.rejects(
    new PostgresDriverLocationRepository(empty.pool).setOnline("driver-1", "vehicle-1"),
    /balance must be positive/,
  );
  assert.ok(!empty.calls.some((call) => call.sql.includes("INSERT INTO driver_presence")));

  const missing = fakePool({ walletAccountRows: 0 });
  await assert.rejects(
    new PostgresDriverLocationRepository(missing.pool).setOnline("driver-1", "vehicle-1"),
    /wallet must be provisioned/,
  );
});

test("location writes are scoped to authenticated identity and server consent", async () => {
  const { pool, calls } = fakePool();
  const repository = new PostgresDriverLocationRepository(pool);
  await repository.updateLocation("authenticated-driver", update, policy);
  const insert = calls.find((call) => call.sql.includes("INSERT INTO driver_live_locations"));
  assert.ok(insert);
  assert.equal(insert.params?.[0], "authenticated-driver");
  assert.match(calls.find((call) => call.sql.includes("SELECT 1 FROM driver_presence dp"))?.sql ?? "", /driver_location_consents/);
});

test("location updates fail when server-side online or consent checks fail", async () => {
  const { pool } = fakePool({ eligibilityRows: 0 });
  await assert.rejects(
    new PostgresDriverLocationRepository(pool).updateLocation("driver-1", update, policy),
    /current location consent/,
  );
});

test("revoking location consent removes live coordinates and forces offline", async () => {
  const { pool, calls } = fakePool();
  await new PostgresDriverLocationRepository(pool).setLocationConsent("driver-1", false);
  assert.ok(calls.some((call) => call.sql.includes("revoked_at = now()")));
  assert.ok(calls.some((call) => call.sql.includes("UPDATE driver_presence SET status = 'offline'")));
  assert.ok(calls.some((call) => call.sql.includes("DELETE FROM driver_live_locations")));
});

test("driver cannot go offline while an active ride exists", async () => {
  const { pool, calls } = fakePool({ activeRideRows: 1 });
  await assert.rejects(
    new PostgresDriverLocationRepository(pool).setOffline("driver-1"),
    /active ride/,
  );
  assert.ok(!calls.some((call) => call.sql.includes("UPDATE driver_presence SET status = 'offline'")));
});

test("driver can go offline after no active ride remains", async () => {
  const { pool, calls } = fakePool();
  await new PostgresDriverLocationRepository(pool).setOffline("driver-1");
  assert.ok(calls.some((call) => call.sql.includes("UPDATE driver_presence SET status = 'offline'")));
  assert.ok(calls.some((call) => call.sql.includes("DELETE FROM driver_live_locations")));
});
