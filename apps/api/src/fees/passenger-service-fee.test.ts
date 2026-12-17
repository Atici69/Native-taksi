import assert from "node:assert/strict";
import test from "node:test";
import { calculatePassengerServiceFee } from "./passenger-service-fee.js";

test("disabled passenger fee produces no fee line", () => {
  assert.deepEqual(calculatePassengerServiceFee({
    enabled: false,
    amountMinor: 2000,
    vatRateBps: 0,
    version: 1,
  }), {
    enabled: false,
    configVersion: 1,
    baseMinor: 0,
    vatRateBps: 0,
    vatMinor: 0,
    totalMinor: 0,
    currency: "TRY",
  });
});

test("enabled passenger fee calculates VAT using integer kuruş arithmetic", () => {
  assert.deepEqual(calculatePassengerServiceFee({
    enabled: true,
    amountMinor: 2000,
    vatRateBps: 2000,
    version: 3,
  }), {
    enabled: true,
    configVersion: 3,
    baseMinor: 2000,
    vatRateBps: 2000,
    vatMinor: 400,
    totalMinor: 2400,
    currency: "TRY",
  });
});

test("VAT rounding uses half-up integer arithmetic", () => {
  const result = calculatePassengerServiceFee({
    enabled: true,
    amountMinor: 1,
    vatRateBps: 5000,
    version: 1,
  });
  assert.equal(result.vatMinor, 1);
});

test("enabled fee requires a configured VAT rate", () => {
  assert.throws(() => calculatePassengerServiceFee({
    enabled: true,
    amountMinor: 2000,
    vatRateBps: 0,
    version: 1,
  }), /VAT rate must be configured/);
});

test("invalid or unsafe monetary values are rejected", () => {
  assert.throws(() => calculatePassengerServiceFee({
    enabled: false,
    amountMinor: Number.MAX_SAFE_INTEGER + 1,
    vatRateBps: 0,
    version: 1,
  }), TypeError);
});
