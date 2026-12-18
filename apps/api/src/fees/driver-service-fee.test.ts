import assert from "node:assert/strict";
import test from "node:test";
import { calculateDriverServiceFee } from "./driver-service-fee.js";

test("calculates 10 percent driver fee and VAT separately from meter fare", () => {
  const snapshot = calculateDriverServiceFee({
    enabled: true,
    rateBps: 1000,
    vatRateBps: 2000,
    version: 3,
  }, 18_450);

  assert.deepEqual(snapshot, {
    enabled: true,
    configVersion: 3,
    rateBps: 1000,
    vatRateBps: 2000,
    meterFareMinor: 18_450,
    baseMinor: 1_845,
    vatMinor: 369,
    totalMinor: 2_214,
    currency: "TRY",
  });
});

test("rounds base fee and VAT half up in integer kuruş", () => {
  const snapshot = calculateDriverServiceFee({
    enabled: true,
    rateBps: 1000,
    vatRateBps: 1000,
    version: 1,
  }, 5);
  assert.equal(snapshot.baseMinor, 1);
  assert.equal(snapshot.vatMinor, 0);
  assert.equal(snapshot.totalMinor, 1);
});

test("disabled driver fee creates a zero snapshot", () => {
  const snapshot = calculateDriverServiceFee({
    enabled: false,
    rateBps: 1000,
    vatRateBps: 0,
    version: 2,
  }, 18_450);
  assert.equal(snapshot.enabled, false);
  assert.equal(snapshot.baseMinor, 0);
  assert.equal(snapshot.vatMinor, 0);
  assert.equal(snapshot.totalMinor, 0);
});

test("enabled driver fee requires a positive VAT rate", () => {
  assert.throws(() => calculateDriverServiceFee({
    enabled: true,
    rateBps: 1000,
    vatRateBps: 0,
    version: 1,
  }, 18_450), /VAT must be configured/);
});
