import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresPassengerServiceFeeRepository } from "./postgres-passenger-service-fee-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function settingsRow(overrides: Record<string, unknown> = {}) {
  return {
    enabled: false,
    amount_minor: "2000",
    vat_rate_bps: 0,
    version: 1,
    updated_by: null,
    updated_at: now,
    change_reason: "initial_configuration",
    ...overrides,
  };
}

test("getSettings maps integer minor units from PostgreSQL text", async () => {
  const pool = {
    query: async () => ({ rows: [settingsRow()], rowCount: 1 }),
  } as unknown as Pool;
  const settings = await new PostgresPassengerServiceFeeRepository(pool).getSettings();
  assert.equal(settings.amountMinor, 2000);
  assert.equal(settings.enabled, false);
  assert.equal(settings.version, 1);
});

test("admin update is locked, versioned, audited and committed", async () => {
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("SELECT enabled")) return { rows: [settingsRow()], rowCount: 1 };
      if (sql.includes("UPDATE passenger_service_fee_settings")) {
        return {
          rows: [settingsRow({
            enabled: true,
            vat_rate_bps: 2000,
            version: 2,
            updated_by: "admin-1",
            change_reason: "approved",
          })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => statements.push("RELEASE"),
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
  } as unknown as Pool;

  const settings = await new PostgresPassengerServiceFeeRepository(pool).updateSettings({
    actorUserId: "admin-1",
    enabled: true,
    amountMinor: 2000,
    vatRateBps: 2000,
    reason: "approved",
    now,
  });

  assert.equal(settings.enabled, true);
  assert.equal(settings.version, 2);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.some((sql) => sql.includes("FOR UPDATE")));
  assert.ok(statements.some((sql) => sql.includes("INSERT INTO audit_events")));
  assert.ok(statements.includes("COMMIT"));
  assert.equal(statements.at(-1), "RELEASE");
});

test("fee cannot be enabled without a VAT rate", async () => {
  let connected = false;
  const pool = {
    connect: async () => {
      connected = true;
      throw new Error("should not connect");
    },
  } as unknown as Pool;

  await assert.rejects(
    new PostgresPassengerServiceFeeRepository(pool).updateSettings({
      actorUserId: "admin-1",
      enabled: true,
      amountMinor: 2000,
      vatRateBps: 0,
      reason: "enable",
      now,
    }),
    /VAT rate must be configured/,
  );
  assert.equal(connected, false);
});


test("completed ride fee snapshot copies the immutable quote captured at request time", async () => {
  const statements: string[] = [];
  const snapshotRow = {
    enabled: true,
    config_version: 4,
    base_minor: "2000",
    vat_rate_bps: 2000,
    vat_minor: "400",
    total_minor: "2400",
    currency: "TRY" as const,
    snapshot_at: now,
  };
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("SELECT status::text, requested_at")) {
        return {
          rows: [{
            status: "completed",
            requested_at: now,
            enabled: true,
            config_version: 4,
            base_minor: "2000",
            vat_rate_bps: 2000,
            vat_minor: "400",
            total_minor: "2400",
            currency: "TRY",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO ride_passenger_service_fee_snapshots")) {
        return { rows: [snapshotRow], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as PoolClient;

  const snapshot = await new PostgresPassengerServiceFeeRepository({} as Pool)
    .createCompletedRideSnapshot(client, "ride-1", now);

  assert.deepEqual(snapshot, {
    enabled: true,
    configVersion: 4,
    baseMinor: 2000,
    vatRateBps: 2000,
    vatMinor: 400,
    totalMinor: 2400,
    currency: "TRY",
    snapshotAt: now,
  });
  assert.ok(statements.some((sql) => sql.includes("FOR SHARE")));
  assert.ok(!statements.some((sql) => sql.includes("passenger_service_fee_settings")));
  assert.ok(statements.some((sql) => sql.includes("ON CONFLICT (ride_id) DO NOTHING")));
});

test("disabled fee copies a zero request-time quote and duplicate attempts return the original snapshot", async () => {
  const statements: string[] = [];
  const original = {
    enabled: false,
    config_version: 1,
    base_minor: "0",
    vat_rate_bps: 0,
    vat_minor: "0",
    total_minor: "0",
    currency: "TRY" as const,
    snapshot_at: now,
  };
  let inserted = false;
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("SELECT status::text, requested_at")) {
        return {
          rows: [{
            status: "completed",
            requested_at: now,
            enabled: false,
            config_version: 1,
            base_minor: "0",
            vat_rate_bps: 0,
            vat_minor: "0",
            total_minor: "0",
            currency: "TRY",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO ride_passenger_service_fee_snapshots")) {
        if (inserted) return { rows: [], rowCount: 0 };
        inserted = true;
        return { rows: [original], rowCount: 1 };
      }
      if (sql.includes("FROM ride_passenger_service_fee_snapshots")) {
        return { rows: [original], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as PoolClient;
  const repository = new PostgresPassengerServiceFeeRepository({} as Pool);

  const first = await repository.createCompletedRideSnapshot(client, "ride-2", now);
  const replay = await repository.createCompletedRideSnapshot(client, "ride-2", now);

  assert.equal(first.enabled, false);
  assert.equal(first.totalMinor, 0);
  assert.deepEqual(replay, first);
  assert.equal(statements.filter((sql) => sql.includes("INSERT INTO ride_passenger_service_fee_snapshots")).length, 2);
  assert.ok(!statements.some((sql) => sql.includes("passenger_service_fee_settings")));
});

test("fee snapshot cannot be created for a non-completed ride", async () => {
  const client = {
    query: async () => ({ rows: [{ status: "in_progress" }], rowCount: 1 }),
  } as unknown as PoolClient;
  await assert.rejects(
    new PostgresPassengerServiceFeeRepository({} as Pool)
      .createCompletedRideSnapshot(client, "ride-3", now),
    /requires a completed ride/,
  );
});
