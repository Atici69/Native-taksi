import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresRideRequestRepository } from "./postgres-ride-request-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const input = {
  authenticatedPassengerId: "passenger-1",
  pickup: { latitude: 41.0082, longitude: 28.9784 },
  destination: { latitude: 41.02, longitude: 29.01 },
  idempotencyKey: "passenger-request-001",
  now,
};

function fakePool(options: {
  role?: boolean;
  existing?: boolean;
  active?: boolean;
  samePayload?: boolean;
  feeEnabled?: boolean;
  feeAmountMinor?: string;
  feeVatRateBps?: number;
  feeVersion?: number;
} = {}) {
  const calls: string[] = [];
  const values: unknown[][] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push(sql);
      values.push(params ?? []);
      if (sql.includes("FROM user_roles")) return { rows: [{}], rowCount: options.role === false ? 0 : 1 };
      if (sql.includes("FROM rides WHERE request_idempotency_key")) {
        if (!options.existing) return { rows: [], rowCount: 0 };
        return {
          rows: [{
            id: "ride-existing",
            passenger_user_id: options.samePayload === false ? "passenger-other" : "passenger-1",
            requested_at: now,
            dispatch_expires_at: new Date(now.getTime() + 90_000),
            status: "requested",
            pickup_distance: options.samePayload === false ? "100" : "0",
            destination_matches: options.samePayload !== false,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM rides WHERE passenger_user_id")) {
        return { rows: options.active ? [{}] : [], rowCount: options.active ? 1 : 0 };
      }
      if (sql.includes("FROM passenger_service_fee_settings")) {
        return {
          rows: [{
            enabled: options.feeEnabled ?? false,
            amount_minor: options.feeAmountMinor ?? "2000",
            vat_rate_bps: options.feeVatRateBps ?? 0,
            version: options.feeVersion ?? 1,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO rides")) {
        return { rows: [{ id: "ride-new", requested_at: now, dispatch_expires_at: new Date(now.getTime() + 90_000) }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return { pool: { connect: async () => client } as unknown as Pool, calls, values };
}

test("passenger ride request persists pickup, destination, expiry and audit events", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresRideRequestRepository(pool).createRideRequest(input);
  assert.equal(result.rideId, "ride-new");
  assert.equal(result.status, "requested");
  assert.equal(result.replayed, false);
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO rides")));
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO ride_events")));
  assert.ok(calls.some((sql) => sql.includes("INSERT INTO audit_events")));
});

test("disabled passenger fee snapshots zero amounts on new ride", async () => {
  const { pool, values } = fakePool({ feeEnabled: false });
  await new PostgresRideRequestRepository(pool).createRideRequest(input);
  const insertValues = values.find((entry, index) => index >= 0 && entry.length === 16);
  assert.ok(insertValues);
  assert.equal(insertValues[9], false);
  assert.equal(insertValues[10], 1);
  assert.equal(insertValues[11], 0);
  assert.equal(insertValues[12], 0);
  assert.equal(insertValues[13], 0);
  assert.equal(insertValues[14], 0);
  assert.equal(insertValues[15], "TRY");
});

test("enabled passenger fee snapshots base, VAT and total amounts on new ride", async () => {
  const { pool, values } = fakePool({
    feeEnabled: true,
    feeAmountMinor: "2000",
    feeVatRateBps: 2000,
    feeVersion: 4,
  });
  await new PostgresRideRequestRepository(pool).createRideRequest(input);
  const insertValues = values.find((entry) => entry.length === 16);
  assert.ok(insertValues);
  assert.equal(insertValues[9], true);
  assert.equal(insertValues[10], 4);
  assert.equal(insertValues[11], 2000);
  assert.equal(insertValues[12], 2000);
  assert.equal(insertValues[13], 400);
  assert.equal(insertValues[14], 2400);
  assert.equal(insertValues[15], "TRY");
});

test("same idempotency key and same payload returns existing request", async () => {
  const { pool, calls } = fakePool({ existing: true });
  const result = await new PostgresRideRequestRepository(pool).createRideRequest(input);
  assert.equal(result.rideId, "ride-existing");
  assert.equal(result.replayed, true);
  assert.ok(!calls.some((sql) => sql.includes("INSERT INTO rides")));
});

test("idempotency key cannot be reused with another payload or passenger", async () => {
  const { pool } = fakePool({ existing: true, samePayload: false });
  await assert.rejects(new PostgresRideRequestRepository(pool).createRideRequest(input), /different ride request/);
});

test("passenger cannot create a second active ride and driver cannot request as passenger", async () => {
  const active = fakePool({ active: true });
  await assert.rejects(new PostgresRideRequestRepository(active.pool).createRideRequest(input), /already has an active ride/);
  const noRole = fakePool({ role: false });
  await assert.rejects(new PostgresRideRequestRepository(noRole.pool).createRideRequest(input), /Only a passenger/);
});

test("invalid coordinates and idempotency keys are rejected", async () => {
  const { pool } = fakePool();
  await assert.rejects(new PostgresRideRequestRepository(pool).createRideRequest({
    ...input, pickup: { latitude: 91, longitude: 0 },
  }), RangeError);
  await assert.rejects(new PostgresRideRequestRepository(pool).createRideRequest({
    ...input, idempotencyKey: " ",
  }), TypeError);
});
