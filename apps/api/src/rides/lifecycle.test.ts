import assert from "node:assert/strict";
import test from "node:test";
import {
  completeRideWithMeterEvidence,
  transitionRide,
  type MeterEvidenceVerifier,
  type MeterReadingEnvelope,
} from "./lifecycle.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const reading: MeterReadingEnvelope = {
  deviceId: "authorized-meter-device",
  transactionReference: "meter-tx-0001",
  amountMinor: 18450,
  currency: "TRY",
  capturedAt: new Date(now.getTime() - 1000),
  signedPayload: "signed-device-payload",
};
const validVerifier: MeterEvidenceVerifier = {
  verify: async () => ({
    verified: true,
    providerId: "approved-provider-adapter",
    verifiedAt: now,
  }),
};

test("ride progresses through legal non-terminal states", () => {
  const ride = transitionRide(
    transitionRide({ id: "ride-1", status: "requested" }, "accepted"),
    "driver_arrived",
  );
  assert.equal(ride.status, "driver_arrived");
  assert.equal(transitionRide(ride, "in_progress").status, "in_progress");
});

test("plain transition cannot complete a ride", () => {
  assert.throws(
    () => transitionRide({ id: "ride-2", status: "in_progress" }, "completed"),
    /verified meter evidence/,
  );
});

test("completion requires successful provider verification", async () => {
  const result = await completeRideWithMeterEvidence(
    { id: "ride-3", status: "in_progress" }, reading, validVerifier, now,
  );
  assert.equal(result.status, "completed");
  assert.equal(result.meterEvidence.providerId, "approved-provider-adapter");
});

test("unverified or invalid meter evidence cannot complete a ride", async () => {
  const invalidVerifier: MeterEvidenceVerifier = {
    verify: async () => ({ verified: false, providerId: "", verifiedAt: now }),
  };
  await assert.rejects(
    completeRideWithMeterEvidence(
      { id: "ride-4", status: "in_progress" }, reading, invalidVerifier, now,
    ),
    /could not be verified/,
  );
  await assert.rejects(
    completeRideWithMeterEvidence(
      { id: "ride-4", status: "in_progress" },
      { ...reading, amountMinor: 0 },
      validVerifier,
      now,
    ),
    /envelope is invalid/,
  );
});

test("completed and cancelled rides are terminal", () => {
  assert.throws(
    () => transitionRide({ id: "ride-5", status: "completed" }, "cancelled"),
    /Invalid ride transition/,
  );
  assert.throws(
    () => transitionRide({ id: "ride-6", status: "cancelled" }, "accepted"),
    /Invalid ride transition/,
  );
});
