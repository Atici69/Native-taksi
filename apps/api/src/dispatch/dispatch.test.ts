import assert from "node:assert/strict";
import test from "node:test";
import { distanceMeters, rankEligibleDrivers, type DispatchCandidate } from "./dispatch-policy.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const pickup = { latitude: 41.0082, longitude: 28.9784 };
const candidate = (overrides: Partial<DispatchCandidate> = {}): DispatchCandidate => ({
  driverId: "driver-1",
  location: { latitude: 41.009, longitude: 28.979 },
  locationUpdatedAt: new Date(now.getTime() - 10_000),
  isOnline: true,
  driverApproved: true,
  vehicleApproved: true,
  walletBalanceMinor: 1000,
  ...overrides,
});

const policy = { now, maxLocationAgeSeconds: 30, maxDistanceMeters: 3000 };

test("distance calculation returns zero for identical points", () => {
  assert.equal(distanceMeters(pickup, pickup), 0);
});

test("dispatch ranks eligible drivers by proximity", () => {
  const result = rankEligibleDrivers(pickup, [
    candidate({ driverId: "farther", location: { latitude: 41.012, longitude: 28.982 } }),
    candidate({ driverId: "nearer" }),
  ], policy);
  assert.deepEqual(result.map((item) => item.driverId), ["nearer", "farther"]);
});

test("offline, unapproved, inactive-vehicle and empty-wallet drivers are excluded", () => {
  const result = rankEligibleDrivers(pickup, [
    candidate({ driverId: "offline", isOnline: false }),
    candidate({ driverId: "unapproved", driverApproved: false }),
    candidate({ driverId: "vehicle", vehicleApproved: false }),
    candidate({ driverId: "empty-wallet", walletBalanceMinor: 0 }),
  ], policy);
  assert.deepEqual(result, []);
  const fractionalWallet = rankEligibleDrivers(pickup, [candidate({ walletBalanceMinor: 0.5 })], policy);
  assert.deepEqual(fractionalWallet, []);
});

test("stale and future-dated locations are excluded", () => {
  const result = rankEligibleDrivers(pickup, [
    candidate({ driverId: "stale", locationUpdatedAt: new Date(now.getTime() - 60_000) }),
    candidate({ driverId: "future", locationUpdatedAt: new Date(now.getTime() + 1000) }),
  ], policy);
  assert.deepEqual(result, []);
});

test("drivers outside radius and invalid coordinates are excluded", () => {
  const result = rankEligibleDrivers(pickup, [
    candidate({ driverId: "outside", location: { latitude: 41.1, longitude: 29.1 } }),
    candidate({ driverId: "invalid", location: { latitude: 95, longitude: 29 } }),
  ], policy);
  assert.deepEqual(result, []);
  assert.throws(() => distanceMeters(pickup, { latitude: 91, longitude: 0 }), RangeError);
});
