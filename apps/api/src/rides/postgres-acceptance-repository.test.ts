import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { PostgresRideAcceptanceRepository } from "./postgres-acceptance-repository.js";

function fakePool(options: { eligible?: boolean } = {}) {
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.startsWith("SELECT event_data")) return { rows: [], rowCount: 0 };
      if (sql.startsWith("SELECT p.driver_user_id")) {
        return { rows: options.eligible === false ? [] : [{ driver_user_id: "driver-1" }], rowCount: options.eligible === false ? 0 : 1 };
      }
      if (sql.startsWith("UPDATE rides")) {
        return {
          rows: [{ id: "ride-1", driver_user_id: "driver-1", vehicle_id: "vehicle-1", accepted_at: new Date("2026-12-17T12:00:00.000Z") }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as unknown as Pool;
  return { pool, statements };
}

test("ride acceptance runs eligibility and assignment in one transaction", async () => {
  const fake = fakePool();
  const result = await new PostgresRideAcceptanceRepository(fake.pool).accept({
    rideId: "ride-1",
    driverId: "driver-1",
    vehicleId: "vehicle-1",
    idempotencyKey: "accept-ride-1-driver-1",
  });
  assert.equal(result.status, "accepted");
  assert.equal(result.driverId, "driver-1");
  assert.equal(fake.statements[0], "BEGIN");
  assert.ok(fake.statements.some((sql) => sql.startsWith("UPDATE rides")));
  assert.ok(fake.statements.some((sql) => sql.startsWith("INSERT INTO ride_events")));
  assert.equal(fake.statements.at(-1), "COMMIT");
});

test("ineligible driver causes transaction rollback", async () => {
  const fake = fakePool({ eligible: false });
  await assert.rejects(
    new PostgresRideAcceptanceRepository(fake.pool).accept({
      rideId: "ride-1",
      driverId: "driver-1",
      vehicleId: "vehicle-1",
      idempotencyKey: "accept-ride-1-driver-1",
    }),
    /not eligible/,
  );
  assert.equal(fake.statements.at(-1), "ROLLBACK");
});

test("invalid command is rejected before database connection", async () => {
  const fake = fakePool();
  await assert.rejects(
    new PostgresRideAcceptanceRepository(fake.pool).accept({
      rideId: " ",
      driverId: "driver-1",
      vehicleId: "vehicle-1",
      idempotencyKey: "key",
    }),
    /command is invalid/,
  );
  assert.equal(fake.statements.length, 0);
});
