import assert from "node:assert/strict";
import test from "node:test";
import { shouldExposeDriverLocation, validateDriverLocation } from "./location.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const update = {
  driverId: "driver-1",
  latitude: 41.0082,
  longitude: 28.9784,
  accuracyMeters: 12,
  recordedAt: new Date(now.getTime() - 5000),
  consentGranted: true,
  driverOnline: true,
};
const policy = {
  now,
  maxAccuracyMeters: 100,
  maxFutureSkewSeconds: 5,
  maxAgeSeconds: 30,
};

test("accepts valid fresh location with consent while driver is online", () => {
  assert.doesNotThrow(() => validateDriverLocation(update, policy));
});

test("rejects location without consent or while offline", () => {
  assert.throws(() => validateDriverLocation({ ...update, consentGranted: false }, policy), /consent/);
  assert.throws(() => validateDriverLocation({ ...update, driverOnline: false }, policy), /Offline/);
});

test("rejects invalid coordinates, poor accuracy and stale timestamps", () => {
  assert.throws(() => validateDriverLocation({ ...update, latitude: 91 }, policy), /Latitude/);
  assert.throws(() => validateDriverLocation({ ...update, accuracyMeters: 500 }, policy), /accuracy/);
  assert.throws(() => validateDriverLocation({
    ...update,
    recordedAt: new Date(now.getTime() - 60_000),
  }, policy), /time window/);
});

test("location is exposed only for approved online drivers with fresh location", () => {
  const valid = {
    driverApproved: true,
    vehicleApproved: true,
    driverOnline: true,
    activeLocationExists: true,
    locationAgeSeconds: 4,
    maxAgeSeconds: 30,
  };
  assert.equal(shouldExposeDriverLocation(valid), true);
  assert.equal(shouldExposeDriverLocation({ ...valid, driverApproved: false }), false);
  assert.equal(shouldExposeDriverLocation({ ...valid, locationAgeSeconds: 31 }), false);
});
