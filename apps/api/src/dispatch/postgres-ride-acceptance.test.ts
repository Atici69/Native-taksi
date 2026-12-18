import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresRideDispatchRepository } from "./postgres-ride-acceptance.js";

const command = {
  rideId: "ride-1",
  authenticatedDriverId: "driver-1",
  idempotencyKey: "accept-ride-1",
  now: new Date("2026-12-17T12:00:00.000Z"),
};

function makePool(options: {
  eligible?: boolean;
  event?: boolean;
  balance?: string;
  activeRide?: boolean;
  rideStatus?: string;
  update?: boolean;
  offer?: boolean;
  expired?: boolean;
} = {}) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("FROM driver_presence dp")) {
        return options.eligible === false
          ? { rows: [], rowCount: 0 }
          : { rows: [{ vehicle_id: "vehicle-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM ride_dispatch_offers WHERE ride_id")) {
        return options.offer === false ? { rows: [], rowCount: 0 } : { rows: [{ vehicle_id: "vehicle-1" }], rowCount: 1 };
      }
      if (sql.includes("FROM ride_events")) {
        return options.event
          ? { rows: [{ actor_user_id: "driver-1", next_status: "accepted" }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (sql.includes("FROM wallet_accounts")) return { rows: [{ id: "wallet-1" }], rowCount: 1 };
      if (sql.includes("FROM wallet_account_balances")) {
        return { rows: [{ balance_minor: options.balance ?? "1000" }], rowCount: 1 };
      }
      if (sql.includes("FROM rides WHERE driver_user_id")) {
        return { rows: options.activeRide ? [{}] : [], rowCount: options.activeRide ? 1 : 0 };
      }
      if (sql.includes("FROM rides WHERE id = $1 FOR UPDATE")) {
        if (options.rideStatus === "missing") return { rows: [], rowCount: 0 };
        const replay = options.event === true;
        return {
          rows: [{
            passenger_user_id: "passenger-1",
            driver_user_id: replay ? "driver-1" : null,
            vehicle_id: replay ? "vehicle-1" : null,
            accepted_at: replay ? command.now : null,
            dispatch_expires_at: options.expired
              ? new Date(command.now.getTime() - 1_000)
              : new Date(command.now.getTime() + 90_000),
            status: options.rideStatus ?? (replay ? "in_progress" : "requested"),
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("UPDATE rides SET status = 'accepted'")) {
        return options.update === false
          ? { rows: [], rowCount: 0 }
          : { rows: [{ accepted_at: command.now }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = { connect: async () => client } as unknown as Pool;
  return { pool, calls };
}

test("acceptance atomically checks eligibility, positive wallet and records ride event", async () => {
  const { pool, calls } = makePool();
  const result = await new PostgresRideDispatchRepository(pool).acceptRide(command);
  assert.equal(result.status, "accepted");
  assert.equal(result.vehicleId, "vehicle-1");
  assert.equal(result.replayed, false);
  assert.ok(calls.some((call) => call.sql.includes("UPDATE rides SET status = 'accepted'")));
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO ride_events")));
  assert.ok(calls.some((call) => call.sql.includes("driver_user_id = $3 AND ride_id <> $1")));
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
  const rideLockIndex = calls.findIndex((call) => call.sql.includes("FROM rides WHERE id = $1 FOR UPDATE"));
  const presenceLockIndex = calls.findIndex((call) => call.sql.includes("FROM driver_presence dp"));
  const offerLockIndex = calls.findIndex((call) => call.sql.includes("FROM ride_dispatch_offers WHERE ride_id"));
  assert.ok(rideLockIndex >= 0 && rideLockIndex < presenceLockIndex);
  assert.ok(presenceLockIndex < offerLockIndex);
});

test("ineligible driver and empty wallet cannot accept rides", async () => {
  const ineligible = makePool({ eligible: false });
  await assert.rejects(new PostgresRideDispatchRepository(ineligible.pool).acceptRide(command), /not eligible/);
  const emptyWallet = makePool({ balance: "0" });
  await assert.rejects(new PostgresRideDispatchRepository(emptyWallet.pool).acceptRide(command), /balance must be positive/);
});

test("driver without an active dispatch offer cannot accept the ride", async () => {
  const { pool } = makePool({ offer: false });
  await assert.rejects(new PostgresRideDispatchRepository(pool).acceptRide(command), /no active offer/);
});

test("driver with an active ride cannot accept another", async () => {
  const { pool } = makePool({ activeRide: true });
  await assert.rejects(new PostgresRideDispatchRepository(pool).acceptRide(command), /already has an active ride/);
});

test("unavailable or expired ride cannot be accepted", async () => {
  const cancelled = makePool({ rideStatus: "cancelled" });
  await assert.rejects(new PostgresRideDispatchRepository(cancelled.pool).acceptRide(command), /no longer available/);
  const expired = makePool({ expired: true });
  await assert.rejects(new PostgresRideDispatchRepository(expired.pool).acceptRide(command), /no longer available/);
});

test("same acceptance idempotency key replays after the dispatch window without another write", async () => {
  const { pool, calls } = makePool({ event: true, expired: true });
  const result = await new PostgresRideDispatchRepository(pool).acceptRide(command);
  assert.equal(result.replayed, true);
  assert.equal(result.status, "in_progress");
  assert.ok(!calls.some((call) => call.sql.includes("UPDATE rides SET status = 'accepted'")));
});
