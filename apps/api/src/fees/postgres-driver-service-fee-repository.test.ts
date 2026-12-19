import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresDriverServiceFeeRepository } from "./postgres-driver-service-fee-repository.js";

const now = new Date("2026-12-18T12:00:00.000Z");

function fakeClient(options: { enabled?: boolean; fareMinor?: string; driverId?: string } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const enabled = options.enabled ?? true;
  const fareMinor = options.fareMinor ?? "18450";
  const driverId = options.driverId ?? "driver-1";
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      calls.push(values === undefined ? { sql } : { sql, values });
      if (sql.includes("SELECT status::text, driver_user_id::text")) {
        return {
          rows: [{
            status: "completed",
            driver_user_id: driverId,
            driver_service_fee_enabled_snapshot: enabled,
            driver_service_fee_config_version: 3,
            driver_service_fee_rate_bps_snapshot: 1000,
            driver_service_fee_vat_rate_bps_snapshot: enabled ? 2000 : 0,
            meter_fare_minor: fareMinor,
            meter_fare_currency: "TRY",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO ride_driver_service_fee_snapshots")) {
        return {
          rows: [{
            enabled,
            config_version: 3,
            rate_bps: 1000,
            vat_rate_bps: enabled ? 2000 : 0,
            meter_fare_minor: fareMinor,
            base_minor: enabled ? "1845" : "0",
            vat_minor: enabled ? "369" : "0",
            total_minor: enabled ? "2214" : "0",
            currency: "TRY",
            snapshot_at: now,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("SELECT id::text FROM wallet_accounts WHERE owner_user_id")) {
        return { rows: [{ id: "driver-wallet" }], rowCount: 1 };
      }
      if (sql.includes("account_code = 'platform:driver-service-fee-revenue:TRY'")) {
        return { rows: [{ id: "revenue-wallet" }], rowCount: 1 };
      }
      if (sql.includes("account_code = 'platform:driver-service-fee-vat-payable:TRY'")) {
        return { rows: [{ id: "vat-wallet" }], rowCount: 1 };
      }
      if (sql.includes("SELECT id::text, event_type, external_reference FROM wallet_journals")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("INSERT INTO wallet_journals")) {
        return { rows: [{ id: "journal-1" }], rowCount: 1 };
      }
      if (sql.includes("SELECT count(*)::text AS entry_count")) {
        return {
          rows: [{
            entry_count: "0",
            debit_total: "0",
            credit_total: "0",
            driver_debit_count: "0",
            revenue_credit_count: "0",
            vat_credit_count: "0",
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  return { client: client as unknown as PoolClient, calls };
}

test("admin setting update is versioned and audited under a row lock", async () => {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("SELECT enabled, rate_bps")) {
        return {
          rows: [{
            enabled: false,
            rate_bps: 1000,
            vat_rate_bps: 0,
            version: 1,
            updated_by: null,
            updated_at: now,
            change_reason: "initial",
          }],
          rowCount: 1,
        };
      }
      if (sql.startsWith("UPDATE driver_service_fee_settings")) {
        return {
          rows: [{
            enabled: true,
            rate_bps: 1000,
            vat_rate_bps: 2000,
            version: 2,
            updated_by: "admin-1",
            updated_at: now,
            change_reason: "approved",
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as unknown as Pool;
  const settings = await new PostgresDriverServiceFeeRepository(pool).updateSettings({
    actorUserId: "admin-1",
    enabled: true,
    rateBps: 1000,
    vatRateBps: 2000,
    reason: "approved",
    now,
  });
  assert.equal(settings.version, 2);
  assert.ok(calls.some((sql) => sql.includes("FOR UPDATE")));
  assert.ok(calls.some((sql) => sql.includes("driver_service_fee.settings_updated")));
  assert.ok(calls.includes("COMMIT"));
});

test("admin cannot enable driver service fee without VAT", async () => {
  const repository = new PostgresDriverServiceFeeRepository({} as Pool);
  await assert.rejects(repository.updateSettings({
    actorUserId: "admin-1",
    enabled: true,
    rateBps: 1000,
    vatRateBps: 0,
    reason: "missing VAT",
    now,
  }), /VAT must be configured/);
});

test("locks driver service fee settings at ride start", async () => {
  let query = "";
  const client = {
    query: async (sql: string) => {
      query = sql;
      return {
        rows: [{
          enabled: true,
          rate_bps: 1000,
          vat_rate_bps: 2000,
          version: 4,
          updated_by: null,
          updated_at: now,
          change_reason: "approved",
        }],
        rowCount: 1,
      };
    },
  } as unknown as PoolClient;
  const settings = await new PostgresDriverServiceFeeRepository({} as Pool)
    .getSettingsForRideStart(client);
  assert.equal(settings.enabled, true);
  assert.equal(settings.version, 4);
  assert.ok(query.includes("FOR SHARE"));
});

test("posts balanced driver debit, platform revenue credit and VAT payable credit", async () => {
  const { client, calls } = fakeClient();
  const snapshot = await new PostgresDriverServiceFeeRepository({} as Pool)
    .createCompletedRideFeeAndPostLedger(client, {
      rideId: "ride-1",
      driverId: "driver-1",
      meterFareMinor: 18_450,
      now,
    });

  assert.equal(snapshot.baseMinor, 1_845);
  assert.equal(snapshot.vatMinor, 369);
  assert.equal(snapshot.totalMinor, 2_214);
  assert.ok(calls.some((call) => call.sql.includes("wallet.driver_service_fee")));
  const entries = calls.filter((call) => call.sql.includes("INSERT INTO wallet_entries"));
  assert.equal(entries.length, 2);
  const feeEntry = entries[0];
  const vatEntry = entries[1];
  assert.ok(feeEntry);
  assert.ok(vatEntry);
  assert.deepEqual(feeEntry.values, ["journal-1", "driver-wallet", 2214, "revenue-wallet", 1845]);
  assert.deepEqual(vatEntry.values, ["journal-1", "vat-wallet", 369]);
  assert.ok(calls.some((call) => call.sql.includes("driver_service_fee_posted")));
});

test("disabled driver fee records a zero snapshot without ledger entries", async () => {
  const { client, calls } = fakeClient({ enabled: false });
  const snapshot = await new PostgresDriverServiceFeeRepository({} as Pool)
    .createCompletedRideFeeAndPostLedger(client, {
      rideId: "ride-2",
      driverId: "driver-1",
      meterFareMinor: 18_450,
      now,
    });
  assert.equal(snapshot.totalMinor, 0);
  assert.ok(!calls.some((call) => call.sql.includes("wallet_entries")));
});

test("settlement rejects a different driver or meter amount", async () => {
  const { client } = fakeClient();
  await assert.rejects(
    new PostgresDriverServiceFeeRepository({} as Pool).createCompletedRideFeeAndPostLedger(client, {
      rideId: "ride-1",
      driverId: "another-driver",
      meterFareMinor: 18_450,
      now,
    }),
    /assigned driver's verified completed meter fare/,
  );
});
