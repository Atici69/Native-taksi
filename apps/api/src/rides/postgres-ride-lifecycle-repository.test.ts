import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresRideLifecycleRepository } from "./postgres-ride-lifecycle-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function fakePool(options: {
  status?: string;
  distance?: string;
  meterDevice?: boolean;
  participant?: boolean;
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
      if (sql.includes("WHERE id = $1 AND (passenger_user_id")) return { rows: [{
        id: "ride-1", status: "completed", passenger_user_id: "passenger-1",
        driver_user_id: "driver-1", vehicle_id: "vehicle-1",
        pickup_latitude: "41.0", pickup_longitude: "29.0",
        destination_latitude: null, destination_longitude: null,
        requested_at: now, accepted_at: now, arrived_at: now, started_at: now,
        completed_at: now, meter_fare_minor: "18450", meter_fare_currency: "TRY",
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
