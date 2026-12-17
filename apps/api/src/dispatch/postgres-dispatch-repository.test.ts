import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { PostgresDispatchRepository } from "./postgres-dispatch-repository.js";

test("nearby query returns ordered eligible drivers from PostGIS", async () => {
  let capturedSql = "";
  let capturedParams: unknown[] = [];
  const fakePool = {
    query: async (sql: string, params: unknown[]) => {
      capturedSql = sql;
      capturedParams = params;
      return {
        rows: [{
          driver_id: "driver-1",
          latitude: "41.0082",
          longitude: "28.9784",
          distance_meters: "120.5",
          wallet_balance_minor: "35000",
        }],
        rowCount: 1,
      };
    },
  } as unknown as Pool;

  const result = await new PostgresDispatchRepository(fakePool).findNearbyEligibleDrivers({
    latitude: 41.0082,
    longitude: 28.9784,
    radiusMeters: 3000,
  });

  assert.equal(result.length, 1);
  assert.equal(result[0]?.driverId, "driver-1");
  assert.equal(result[0]?.distanceMeters, 120.5);
  assert.equal(result[0]?.walletBalanceMinor, 35000);
  assert.match(capturedSql, /ST_DWithin/);
  assert.match(capturedSql, /da\.status = 'approved'/);
  assert.match(capturedSql, /wb\.balance_minor > 0/);
  assert.deepEqual(capturedParams, [41.0082, 28.9784, 3000, 20]);
});

test("nearby query rejects invalid coordinates radius and limit", async () => {
  const fakePool = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Pool;
  const repository = new PostgresDispatchRepository(fakePool);
  await assert.rejects(repository.findNearbyEligibleDrivers({
    latitude: 91, longitude: 0, radiusMeters: 1000,
  }), RangeError);
  await assert.rejects(repository.findNearbyEligibleDrivers({
    latitude: 41, longitude: 29, radiusMeters: 50,
  }), RangeError);
  await assert.rejects(repository.findNearbyEligibleDrivers({
    latitude: 41, longitude: 29, radiusMeters: 1000, limit: 101,
  }), RangeError);
});
