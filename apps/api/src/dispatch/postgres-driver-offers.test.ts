import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { PostgresRideDispatchRepository } from "./postgres-ride-acceptance.js";

const now = new Date("2026-12-17T12:00:00.000Z");

test("driver receives only active non-expired offers with pickup and estimate snapshot", async () => {
  let sql = "";
  const pool = {
    query: async (statement: string) => {
      sql = statement;
      return { rows: [{
        ride_id: "ride-1",
        expires_at: new Date(now.getTime() + 30_000),
        distance_meters: "850",
        pickup_latitude: "41.0082",
        pickup_longitude: "28.9784",
        destination_latitude: null,
        destination_longitude: null,
        requested_at: now,
        estimated_fare_minor: "12000",
      }], rowCount: 1 };
    },
  } as unknown as Pool;
  const offers = await new PostgresRideDispatchRepository(pool).listActiveOffers("driver-1", now);
  assert.equal(offers[0]?.rideId, "ride-1");
  assert.equal(offers[0]?.distanceMeters, 850);
  assert.equal(offers[0]?.pickup.latitude, 41.0082);
  assert.equal(offers[0]?.estimatedFareMinor, 12000);
  assert.ok(sql.includes("o.status = 'offered'"));
  assert.ok(sql.includes("o.expires_at > $2"));
});

test("driver offer query rejects invalid limits", async () => {
  const pool = {} as Pool;
  await assert.rejects(
    new PostgresRideDispatchRepository(pool).listActiveOffers("driver-1", now, 1000),
    TypeError,
  );
});
