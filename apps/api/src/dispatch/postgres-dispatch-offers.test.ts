import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresRideDispatchRepository } from "./postgres-ride-acceptance.js";

const now = new Date("2026-12-17T12:00:00.000Z");

function fakePool(options: { rideExists?: boolean; candidateCount?: number } = {}) {
  const calls: string[] = [];
  let offerCounter = 0;
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("SELECT ST_Y(pickup_location")) {
        return options.rideExists === false
          ? { rows: [], rowCount: 0 }
          : { rows: [{ latitude: "41.0082", longitude: "28.9784", expires_at: new Date(now.getTime() + 90_000) }], rowCount: 1 };
      }
      if (sql.includes("SELECT dp.driver_user_id::text AS driver_id")) {
        const count = options.candidateCount ?? 2;
        return {
          rows: Array.from({ length: count }, (_, index) => ({
            driver_id: `driver-${index + 1}`,
            vehicle_id: `vehicle-${index + 1}`,
            distance_meters: String(100 + index * 100),
            preferred_language: "tr",
          })),
          rowCount: count,
        };
      }
      if (sql.includes("INSERT INTO ride_dispatch_offers")) {
        offerCounter++;
        return { rows: [{ id: `offer-${offerCounter}` }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return { pool: { connect: async () => client } as unknown as Pool, calls };
}

test("dispatch creates offers and in-app/push notifications for eligible drivers", async () => {
  const { pool, calls } = fakePool();
  const count = await new PostgresRideDispatchRepository(pool).createOffersForRide("ride-1", now);
  assert.equal(count, 2);
  assert.ok(calls.some((sql) => sql.includes("driver_location_consents")));
  assert.ok(calls.some((sql) => sql.includes("wallet_account_balances")));
  assert.ok(calls.some((sql) => sql.includes("FOR UPDATE OF dp SKIP LOCKED")));
  assert.equal(calls.filter((sql) => sql.includes("INSERT INTO notification_outbox")).length, 4);
  assert.ok(calls.includes("COMMIT"));
});

test("dispatch returns zero when ride is missing, expired or no longer requested", async () => {
  const { pool, calls } = fakePool({ rideExists: false });
  const count = await new PostgresRideDispatchRepository(pool).createOffersForRide("ride-1", now);
  assert.equal(count, 0);
  assert.ok(!calls.some((sql) => sql.includes("INSERT INTO ride_dispatch_offers")));
});

test("dispatch validates the maximum number of offers", async () => {
  const { pool } = fakePool();
  await assert.rejects(
    new PostgresRideDispatchRepository(pool).createOffersForRide("ride-1", now, 51),
    TypeError,
  );
});
