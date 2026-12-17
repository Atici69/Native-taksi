import assert from "node:assert/strict";
import test from "node:test";
import { estimateFare, type TariffSnapshot } from "./estimate.js";

const effectiveFrom = new Date("2026-12-01T00:00:00.000Z");
const tariff: TariffSnapshot = {
  tariffId: "istanbul-standard-2026-12",
  regionCode: "TR-34",
  vehicleClass: "commercial_taxi",
  effectiveFrom,
  openingFareMinor: 4200,
  perKilometerMinor: 2800,
  perMinuteMinor: 500,
  minimumFareMinor: 12000,
  sourceReference: "official-tariff-decision-reference",
};

test("estimate is explicitly non-binding and uses integer minor units", () => {
  const result = estimateFare(tariff, {
    distanceMeters: 2401,
    durationSeconds: 121,
    at: new Date("2026-12-17T12:00:00.000Z"),
  });
  assert.equal(result.kind, "estimate");
  assert.equal(result.binding, false);
  assert.equal(result.currency, "TRY");
  assert.equal(result.amountMinor, 4200 + 3 * 2800 + 3 * 500);
});

test("minimum fare is applied to short estimates", () => {
  const result = estimateFare(tariff, {
    distanceMeters: 0,
    durationSeconds: 0,
    at: new Date("2026-12-17T12:00:00.000Z"),
  });
  assert.equal(result.amountMinor, 12000);
});

test("estimate refuses tariff outside its effective date range", () => {
  assert.throws(() => estimateFare(tariff, {
    distanceMeters: 1000,
    durationSeconds: 60,
    at: new Date("2026-11-30T23:59:59.000Z"),
  }), /not effective/);
  assert.throws(() => estimateFare({
    ...tariff,
    effectiveUntil: new Date("2026-12-10T00:00:00.000Z"),
  }, {
    distanceMeters: 1000,
    durationSeconds: 60,
    at: new Date("2026-12-17T12:00:00.000Z"),
  }), /not effective/);
});

test("negative and unsafe estimate inputs are rejected", () => {
  assert.throws(() => estimateFare(tariff, {
    distanceMeters: -1,
    durationSeconds: 60,
    at: new Date("2026-12-17T12:00:00.000Z"),
  }), RangeError);
});
