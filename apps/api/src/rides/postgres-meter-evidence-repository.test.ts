import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import type { MeterEvidenceVerifier, MeterReadingEnvelope } from "./lifecycle.js";
import { PostgresMeterEvidenceRepository } from "./postgres-meter-evidence-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const reading: MeterReadingEnvelope = {
  deviceId: "meter-device-01",
  transactionReference: "transaction-01",
  amountMinor: 18450,
  currency: "TRY",
  capturedAt: new Date("2026-12-17T11:59:00.000Z"),
  signedPayload: "signed-provider-payload",
};
const verifier: MeterEvidenceVerifier = {
  verify: async () => ({ verified: true, providerId: "approved_meter_vendor", verifiedAt: now }),
};

function fakePool(options: {
  actor?: boolean;
  vehicle?: boolean;
  ride?: boolean;
  device?: boolean;
  startedAt?: Date;
  rideStatus?: string;
  replayEvidence?: {
    amount_minor: string;
    captured_at: Date;
    signed_payload_sha256: string;
    provider_id: string;
    external_device_id: string;
    transaction_reference: string;
  } | null;
} = {}) {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes("FROM user_roles")) return { rows: options.actor === false ? [] : [{}], rowCount: options.actor === false ? 0 : 1 };
      if (sql.includes("FROM vehicles WHERE id")) return { rows: options.vehicle === false ? [] : [{}], rowCount: options.vehicle === false ? 0 : 1 };
      if (sql.includes("FROM rides WHERE id = $1 AND driver_user_id")) return options.ride === false
        ? { rows: [], rowCount: 0 }
        : { rows: [{ vehicle_id: "vehicle-1", started_at: options.startedAt ?? new Date("2026-12-17T11:55:00.000Z"), status: options.rideStatus ?? "in_progress" }], rowCount: 1 };
      if (sql.includes("FROM meter_transactions mt")) return options.replayEvidence
        ? { rows: [options.replayEvidence], rowCount: 1 }
        : { rows: [], rowCount: 0 };
      if (sql.includes("FROM meter_devices WHERE provider_code")) return options.device === false
        ? { rows: [], rowCount: 0 }
        : { rows: [{ id: "meter-internal-1", provider_code: "approved_meter_vendor" }], rowCount: 1 };
      if (sql.startsWith("INSERT INTO meter_devices")) return { rows: [{ id: "meter-internal-1" }], rowCount: 1 };
      if (sql.startsWith("UPDATE meter_devices SET status")) return { rows: [], rowCount: 1 };
      if (sql.startsWith("UPDATE rides SET status = 'completed'")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return { pool: { connect: async () => client } as unknown as Pool, calls };
}

test("meter device registration requires operations and approved active vehicle", async () => {
  const { pool, calls } = fakePool();
  const id = await new PostgresMeterEvidenceRepository(pool).registerDevice({
    vehicleId: "vehicle-1",
    providerCode: "approved_meter_vendor",
    externalDeviceId: reading.deviceId,
    verificationKeyReference: "secret-manager://meter/vendor/key-1",
  }, "operations-1");
  assert.equal(id, "meter-internal-1");
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
  const noVehicle = fakePool({ vehicle: false });
  await assert.rejects(new PostgresMeterEvidenceRepository(noVehicle.pool).registerDevice({
    vehicleId: "vehicle-1",
    providerCode: "approved_meter_vendor",
    externalDeviceId: reading.deviceId,
    verificationKeyReference: "secret-manager://meter/vendor/key-1",
  }, "operations-1"), /approved active vehicle/);
});

test("only operations can approve a pending meter device", async () => {
  const { pool, calls } = fakePool();
  await new PostgresMeterEvidenceRepository(pool).approveDevice("meter-internal-1", "operations-1", now);
  assert.ok(calls.some((call) => call.sql.startsWith("UPDATE meter_devices md SET status = 'active'")));
  const unauthorized = fakePool({ actor: false });
  await assert.rejects(new PostgresMeterEvidenceRepository(unauthorized.pool).approveDevice("meter-internal-1", "support-1", now), /Forbidden/);
});

test("verified authorized meter evidence completes ride and records immutable transaction", async () => {
  const { pool, calls } = fakePool();
  const result = await new PostgresMeterEvidenceRepository(pool).completeRideWithMeterEvidence({
    rideId: "ride-1",
    authenticatedDriverId: "driver-1",
    reading,
    verifier,
    now,
  });
  assert.equal(result.status, "completed");
  assert.equal(result.replayed, false);
  assert.ok(calls.some((call) => call.sql.startsWith("INSERT INTO meter_transactions")));
  assert.ok(calls.some((call) => call.sql.includes("meter_signature_verified = true")));
  assert.ok(calls.some((call) => call.sql.includes("INSERT INTO ride_events")));
  assert.ok(calls.some((call) => call.sql === "COMMIT"));
});

test("invalid provider signature, wrong driver, unknown device and old timestamp cannot complete", async () => {
  const invalidVerifier: MeterEvidenceVerifier = {
    verify: async () => ({ verified: false, providerId: "approved_meter_vendor", verifiedAt: now }),
  };
  const { pool } = fakePool();
  await assert.rejects(new PostgresMeterEvidenceRepository(pool).completeRideWithMeterEvidence({
    rideId: "ride-1", authenticatedDriverId: "driver-1", reading, verifier: invalidVerifier, now,
  }), /could not be verified/);
  const wrongDriver = fakePool({ ride: false });
  await assert.rejects(new PostgresMeterEvidenceRepository(wrongDriver.pool).completeRideWithMeterEvidence({
    rideId: "ride-1", authenticatedDriverId: "other-driver", reading, verifier, now,
  }), /assigned driver/);
  const unknownDevice = fakePool({ device: false });
  await assert.rejects(new PostgresMeterEvidenceRepository(unknownDevice.pool).completeRideWithMeterEvidence({
    rideId: "ride-1", authenticatedDriverId: "driver-1", reading, verifier, now,
  }), /not registered and active/);
  const oldMeter = fakePool({ startedAt: new Date("2026-12-17T12:00:00.000Z") });
  await assert.rejects(new PostgresMeterEvidenceRepository(oldMeter.pool).completeRideWithMeterEvidence({
    rideId: "ride-1", authenticatedDriverId: "driver-1", reading, verifier, now,
  }), /predates the ride start/);
});

test("manual fare amount and future meter timestamp are rejected", async () => {
  const { pool } = fakePool();
  await assert.rejects(new PostgresMeterEvidenceRepository(pool).completeRideWithMeterEvidence({
    rideId: "ride-1",
    authenticatedDriverId: "driver-1",
    reading: { ...reading, amountMinor: 0 },
    verifier,
    now,
  }), /envelope is invalid/);
  await assert.rejects(new PostgresMeterEvidenceRepository(pool).completeRideWithMeterEvidence({
    rideId: "ride-1",
    authenticatedDriverId: "driver-1",
    reading: { ...reading, capturedAt: new Date(now.getTime() + 1_000) },
    verifier,
    now,
  }), /envelope is invalid/);
});

test("exact meter completion retry returns the original completed result without duplicate writes", async () => {
  const { pool, calls } = fakePool({
    rideStatus: "completed",
    replayEvidence: {
      amount_minor: String(reading.amountMinor),
      captured_at: reading.capturedAt,
      signed_payload_sha256: "e1c7f8f5f5d0c8f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f70819",
      provider_id: "approved_meter_vendor",
      external_device_id: reading.deviceId,
      transaction_reference: reading.transactionReference,
    },
  });
  const expectedHash = (await import("node:crypto")).createHash("sha256").update(reading.signedPayload).digest("hex");
  const replayPool = fakePool({
    rideStatus: "completed",
    replayEvidence: {
      amount_minor: String(reading.amountMinor),
      captured_at: reading.capturedAt,
      signed_payload_sha256: expectedHash,
      provider_id: "approved_meter_vendor",
      external_device_id: reading.deviceId,
      transaction_reference: reading.transactionReference,
    },
  });
  const result = await new PostgresMeterEvidenceRepository(replayPool.pool).completeRideWithMeterEvidence({
    rideId: "ride-1",
    authenticatedDriverId: "driver-1",
    reading,
    verifier,
    now,
  });
  assert.equal(result.replayed, true);
  assert.equal(result.status, "completed");
  assert.equal(replayPool.calls.some((call) => call.sql.startsWith("INSERT INTO meter_transactions")), false);
  assert.ok(replayPool.calls.some((call) => call.sql === "COMMIT"));
  void pool;
  void calls;
});

test("completed ride rejects a retry with changed meter evidence", async () => {
  const { pool } = fakePool({
    rideStatus: "completed",
    replayEvidence: {
      amount_minor: "99999",
      captured_at: reading.capturedAt,
      signed_payload_sha256: "0".repeat(64),
      provider_id: "approved_meter_vendor",
      external_device_id: reading.deviceId,
      transaction_reference: reading.transactionReference,
    },
  });
  await assert.rejects(new PostgresMeterEvidenceRepository(pool).completeRideWithMeterEvidence({
    rideId: "ride-1",
    authenticatedDriverId: "driver-1",
    reading,
    verifier,
    now,
  }), /does not match the submitted meter evidence/);
});
