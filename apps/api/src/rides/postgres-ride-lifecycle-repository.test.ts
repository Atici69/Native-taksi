import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresRideLifecycleRepository } from "./postgres-ride-lifecycle-repository.js";
import { PostgresDriverServiceFeeRepository } from "../fees/postgres-driver-service-fee-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function fakePool(options: {
  status?: string;
  distance?: string;
  meterDevice?: boolean;
  participant?: boolean;
  feeEnabled?: boolean;
  rideStatus?: string;
  driverFeeEnabled?: boolean;
} = {}) {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM ride_events")) return { rows: [], rowCount: 0 };
      if (sql.includes("ST_Distance(r.pickup_location")) return {
        rows: [{ status: options.status ?? "accepted", distance_meters: options.distance ?? "100" }],
        rowCount: 1,
      };
      if (sql.includes("FROM rides WHERE id = $1 AND driver_user_id")) return {
        rows: [{ status: options.status ?? "driver_arrived", vehicle_id: "vehicle-1" }],
        rowCount: 1,
      };
      if (sql.includes("FROM driver_service_fee_settings")) return {
        rows: [{
          enabled: options.driverFeeEnabled ?? false,
          rate_bps: 1000,
          vat_rate_bps: options.driverFeeEnabled ? 2000 : 0,
          version: 3,
          updated_by: null,
          updated_at: now,
          change_reason: "test",
        }],
        rowCount: 1,
      };
      if (sql.includes("FROM meter_devices")) return {
        rows: options.meterDevice === false ? [] : [{}],
        rowCount: options.meterDevice === false ? 0 : 1,
      };
      if (sql.includes("FROM rides WHERE id = $1 FOR UPDATE")) return {
        rows: options.participant === false ? [] : [{
          status: options.status ?? "accepted",
          passenger_user_id: "passenger-1",
          driver_user_id: "driver-1",
        }],
        rowCount: options.participant === false ? 0 : 1,
      };
      if (sql.startsWith("UPDATE rides")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("SELECT id::text FROM rides WHERE passenger_user_id")) return { rows: [{ id: "ride-1" }], rowCount: 1 };
      if (sql.includes("WHERE r.id = $1 AND (r.passenger_user_id")) return { rows: [{
        id: "ride-1", status: options.rideStatus ?? "completed", passenger_user_id: "passenger-1",
        driver_user_id: "driver-1", vehicle_id: "vehicle-1",
        pickup_latitude: "41.0", pickup_longitude: "29.0",
        destination_latitude: null, destination_longitude: null,
        requested_at: now, accepted_at: now, arrived_at: now, started_at: now,
        completed_at: now, meter_fare_minor: "18450", meter_fare_currency: "TRY",
        passenger_service_fee_enabled: options.feeEnabled ?? false,
        passenger_service_fee_base_minor: options.feeEnabled ? "2000" : null,
        passenger_service_fee_vat_rate_bps: options.feeEnabled ? 2000 : null,
        passenger_service_fee_vat_minor: options.feeEnabled ? "400" : null,
        passenger_service_fee_total_minor: options.feeEnabled ? "2400" : null,
      }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("assigned driver can mark arrival within 200 meters of pickup", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresRideLifecycleRepository(pool).markDriverArrived({
    rideId: "ride-1", authenticatedDriverId: "driver-1", idempotencyKey: "arrived-1", now,
  });
  assert.equal(result.status, "driver_arrived");
  assert.ok(calls.some((sql) => sql.includes("ST_Distance(r.pickup_location")));
  assert.ok(calls.some((sql) => sql.includes("actor_user_id = $3")));
  assert.ok(calls.some((sql) => sql.includes("UPDATE rides SET status = 'driver_arrived'")));
});

test("arrival is rejected outside pickup radius and start requires active meter device", async () => {
  const tooFar = fakePool({ distance: "500" });
  await assert.rejects(new PostgresRideLifecycleRepository(tooFar.pool).markDriverArrived({
    rideId: "ride-1", authenticatedDriverId: "driver-1", idempotencyKey: "arrived-1", now,
  }), /within 200 meters/);
  const noMeter = fakePool({ status: "driver_arrived", meterDevice: false });
  await assert.rejects(new PostgresRideLifecycleRepository(noMeter.pool).startRide({
    rideId: "ride-1", authenticatedDriverId: "driver-1", idempotencyKey: "start-1", now,
  }), /approved active taximeter/);
});

test("driver can start only after arrival and registered meter device", async () => {
  const { pool, calls } = fakePool({ status: "driver_arrived" });
  const result = await new PostgresRideLifecycleRepository(pool).startRide({
    rideId: "ride-1", authenticatedDriverId: "driver-1", idempotencyKey: "start-1", now,
  });
  assert.equal(result.status, "in_progress");
  assert.ok(calls.some((sql) => sql.includes("UPDATE rides SET status = 'in_progress'")));
  assert.ok(calls.some((sql) => sql.includes("actor_user_id = $3")));
});

test("ride start locks the driver service fee rate and VAT snapshot", async () => {
  const { pool, calls } = fakePool({ status: "driver_arrived", driverFeeEnabled: true });
  const feeRepository = new PostgresDriverServiceFeeRepository(pool);
  const result = await new PostgresRideLifecycleRepository(pool, feeRepository).startRide({
    rideId: "ride-1",
    authenticatedDriverId: "driver-1",
    idempotencyKey: "start-with-fee-1",
    now,
  });
  assert.equal(result.status, "in_progress");
  assert.ok(calls.some((sql) => sql.includes("FROM driver_service_fee_settings") && sql.includes("FOR SHARE")));
  assert.ok(calls.some((sql) => sql.includes("driver_service_fee_rate_bps_snapshot")));
});

test("participants can cancel before trip start but not during trip", async () => {
  const { pool, calls } = fakePool({ status: "accepted" });
  const result = await new PostgresRideLifecycleRepository(pool).cancelRide({
    rideId: "ride-1", authenticatedActorId: "passenger-1",
    idempotencyKey: "cancel-1", reason: "Changed plans", now,
  });
  assert.equal(result.status, "cancelled");
  assert.ok(calls.some((sql) => sql.includes("UPDATE rides SET status = 'cancelled'")));
  assert.ok(calls.some((sql) => sql.includes("actor_user_id = $3")));
  const inProgress = fakePool({ status: "in_progress" });
  await assert.rejects(new PostgresRideLifecycleRepository(inProgress.pool).cancelRide({
    rideId: "ride-1", authenticatedActorId: "passenger-1",
    idempotencyKey: "cancel-2", reason: "Changed plans", now,
  }), /cancel before the trip starts/);
});

test("ride history is participant scoped and includes verified fare snapshot", async () => {
  const { pool } = fakePool();
  const repository = new PostgresRideLifecycleRepository(pool);
  const ride = await repository.getRide("ride-1", "passenger-1");
  assert.equal(ride?.meterFareMinor, 18450);
  assert.equal(ride?.meterFareCurrency, "TRY");
  const history = await repository.listRides("passenger-1");
  assert.equal(history.length, 1);
});

test("ride detail exposes passenger service fee separately from meter fare", async () => {
  const { pool } = fakePool({ feeEnabled: true });
  const ride = await new PostgresRideLifecycleRepository(pool).getRide("ride-1", "passenger-1");
  assert.equal(ride?.meterFareMinor, 18450);
  assert.deepEqual(ride?.passengerServiceFee, {
    baseMinor: 2000,
    vatRateBps: 2000,
    vatMinor: 400,
    totalMinor: 2400,
    currency: "TRY",
  });
});

test("ride detail exposes the request-time passenger service fee before completion", async () => {
  const { pool } = fakePool({ feeEnabled: true, rideStatus: "requested" });
  const ride = await new PostgresRideLifecycleRepository(pool).getRide("ride-1", "passenger-1");
  assert.equal(ride?.status, "requested");
  assert.deepEqual(ride?.passengerServiceFee, {
    baseMinor: 2000,
    vatRateBps: 2000,
    vatMinor: 400,
    totalMinor: 2400,
    currency: "TRY",
  });
});

test("ride detail hides disabled passenger service fee snapshot", async () => {
  const { pool } = fakePool({ feeEnabled: false });
  const ride = await new PostgresRideLifecycleRepository(pool).getRide("ride-1", "passenger-1");
  assert.equal(ride?.passengerServiceFee, null);
});
