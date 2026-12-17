import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type { MeterEvidenceVerifier, MeterReadingEnvelope, MeterVerificationResult } from "./lifecycle.js";

export interface MeterDeviceRegistration {
  vehicleId: string;
  providerCode: string;
  externalDeviceId: string;
  verificationKeyReference: string;
}

export class PostgresMeterEvidenceRepository {
  constructor(private readonly pool: Pool) {}

  async registerDevice(input: MeterDeviceRegistration, authenticatedActorId: string): Promise<string> {
    if (!authenticatedActorId.trim() || !input.vehicleId.trim() ||
      !/^[a-z][a-z0-9_-]{1,39}$/.test(input.providerCode) ||
      !input.externalDeviceId.trim() || input.externalDeviceId.length > 128 ||
      !input.verificationKeyReference.trim() || input.verificationKeyReference.length > 200) {
      throw new TypeError("Meter device registration is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [authenticatedActorId],
      );
      if (actor.rowCount !== 1) throw new Error("Forbidden: meter device registration requires operations permission.");
      const vehicle = await client.query(
        "SELECT 1 FROM vehicles WHERE id = $1 AND approval_status = 'approved' AND is_active = true",
        [input.vehicleId],
      );
      if (vehicle.rowCount !== 1) throw new Error("Meter device can only be registered to an approved active vehicle.");
      const result = await client.query<{ id: string }>(
        "INSERT INTO meter_devices (vehicle_id, provider_code, external_device_id, verification_key_reference, registered_by) VALUES ($1, $2, $3, $4, $5) RETURNING id::text",
        [input.vehicleId, input.providerCode, input.externalDeviceId, input.verificationKeyReference, authenticatedActorId],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new Error("Meter device registration failed.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1, 'meter_device.registered', 'meter_device', $2, jsonb_build_object('providerCode', $3::text, 'vehicleId', $4::text))",
        [authenticatedActorId, id, input.providerCode, input.vehicleId],
      );
      await client.query("COMMIT");
      return id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async approveDevice(deviceId: string, authenticatedReviewerId: string, now: Date): Promise<void> {
    if (!deviceId.trim() || !authenticatedReviewerId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Meter device approval command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [authenticatedReviewerId],
      );
      if (actor.rowCount !== 1) throw new Error("Forbidden: meter device approval requires operations permission.");
      const updated = await client.query(
        "UPDATE meter_devices md SET status = 'active', approved_by = $2, approved_at = $3 FROM vehicles v WHERE md.id = $1 AND md.vehicle_id = v.id AND md.status = 'pending' AND v.approval_status = 'approved' AND v.is_active = true AND (md.valid_until IS NULL OR md.valid_until > $3)",
        [deviceId, authenticatedReviewerId, now],
      );
      if (updated.rowCount !== 1) throw new Error("Meter device is not pending or its vehicle is not approved.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'meter_device.approved', 'meter_device', $2, '{}'::jsonb, $3)",
        [authenticatedReviewerId, deviceId, now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async completeRideWithMeterEvidence(input: {
    rideId: string;
    authenticatedDriverId: string;
    reading: MeterReadingEnvelope;
    verifier: MeterEvidenceVerifier;
    now: Date;
  }): Promise<{ rideId: string; status: "completed"; meterEvidence: MeterVerificationResult; replayed: boolean }> {
    const reading = input.reading;
    if (!input.rideId.trim() || !input.authenticatedDriverId.trim() ||
      !reading.deviceId.trim() || !reading.transactionReference.trim() ||
      reading.transactionReference.length > 128 || !reading.signedPayload.trim() ||
      reading.signedPayload.length > 100_000 || !Number.isSafeInteger(reading.amountMinor) ||
      reading.amountMinor <= 0 || reading.currency !== "TRY" ||
      !Number.isFinite(reading.capturedAt.getTime()) || !Number.isFinite(input.now.getTime()) ||
      reading.capturedAt > input.now) {
      throw new TypeError("Meter reading envelope is invalid.");
    }

    const verification = await input.verifier.verify(reading);
    if (!verification.verified || !verification.providerId.trim() ||
      !Number.isFinite(verification.verifiedAt.getTime()) || verification.verifiedAt > input.now) {
      throw new Error("Meter device evidence could not be verified.");
    }

    const payloadHash = createHash("sha256").update(reading.signedPayload).digest("hex");
    const idempotencyKey = "meter:" + createHash("sha256")
      .update(reading.deviceId + ":" + reading.transactionReference)
      .digest("hex");

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const rideResult = await client.query<{ vehicle_id: string; started_at: Date; status: string }>(
        "SELECT vehicle_id::text, started_at, status::text FROM rides WHERE id = $1 AND driver_user_id = $2 FOR UPDATE",
        [input.rideId, input.authenticatedDriverId],
      );
      const ride = rideResult.rows[0];
      if (!ride || !ride.vehicle_id || !ride.started_at) {
        throw new Error("Only the assigned driver can complete a ride.");
      }
      if (ride.status === "completed") {
        const replay = await client.query<{
          amount_minor: string;
          captured_at: Date;
          signed_payload_sha256: string;
          provider_id: string;
          external_device_id: string;
          transaction_reference: string;
        }>(
          `SELECT mt.amount_minor::text, mt.captured_at, mt.signed_payload_sha256,
                  mt.provider_id, md.external_device_id, mt.transaction_reference
             FROM meter_transactions mt
             JOIN meter_devices md ON md.id = mt.meter_device_id
            WHERE mt.ride_id = $1`,
          [input.rideId],
        );
        const prior = replay.rows[0];
        const sameEvidence = prior &&
          prior.amount_minor === String(reading.amountMinor) &&
          new Date(prior.captured_at).getTime() === reading.capturedAt.getTime() &&
          prior.signed_payload_sha256 === payloadHash &&
          prior.provider_id === verification.providerId &&
          prior.external_device_id === reading.deviceId &&
          prior.transaction_reference === reading.transactionReference;
        if (!sameEvidence) {
          throw new Error("Completed ride does not match the submitted meter evidence.");
        }
        await client.query("COMMIT");
        return {
          rideId: input.rideId,
          status: "completed",
          meterEvidence: verification,
          replayed: true,
        };
      }
      if (ride.status !== "in_progress") {
        throw new Error("Only an in-progress ride can be completed.");
      }
      if (reading.capturedAt < ride.started_at) {
        throw new Error("Meter transaction timestamp predates the ride start.");
      }

      const deviceResult = await client.query<{ id: string; provider_code: string }>(
        "SELECT id::text, provider_code FROM meter_devices WHERE provider_code = $1 AND external_device_id = $2 AND vehicle_id = $3 AND status = 'active' AND valid_from <= $4 AND (valid_until IS NULL OR valid_until > $4) FOR UPDATE",
        [verification.providerId, reading.deviceId, ride.vehicle_id, reading.capturedAt],
      );
      const device = deviceResult.rows[0];
      if (!device) throw new Error("Meter device is not registered and active for this vehicle/provider.");

      await client.query(
        "INSERT INTO meter_transactions (ride_id, meter_device_id, transaction_reference, amount_minor, currency, captured_at, signed_payload_sha256, provider_id, verified_at) VALUES ($1, $2, $3, $4, 'TRY', $5, $6, $7, $8)",
        [input.rideId, device.id, reading.transactionReference, reading.amountMinor, reading.capturedAt, payloadHash, verification.providerId, verification.verifiedAt],
      );
      const updated = await client.query(
        "UPDATE rides SET status = 'completed', completed_at = $2, meter_device_id = $3, meter_transaction_reference = $4, meter_fare_minor = $5, meter_fare_currency = 'TRY', meter_captured_at = $6, meter_signature_verified = true, version = version + 1 WHERE id = $1 AND status = 'in_progress'",
        [input.rideId, input.now, reading.deviceId, reading.transactionReference, reading.amountMinor, reading.capturedAt],
      );
      if (updated.rowCount !== 1) throw new Error("Ride completion lost a concurrent state transition.");

      await client.query(
        "INSERT INTO ride_events (ride_id, actor_user_id, previous_status, next_status, idempotency_key, event_data, occurred_at) VALUES ($1, $2, 'in_progress', 'completed', $3, jsonb_build_object('meterDeviceId', $4::text, 'meterTransactionReference', $5::text, 'amountMinor', $6::bigint, 'providerId', $7::text), $8)",
        [input.rideId, input.authenticatedDriverId, idempotencyKey, reading.deviceId, reading.transactionReference, reading.amountMinor, verification.providerId, input.now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'ride.completed_with_verified_meter', 'ride', $2, jsonb_build_object('meterDeviceId', $3::text, 'providerId', $4::text, 'amountMinor', $5::bigint), $6)",
        [input.authenticatedDriverId, input.rideId, reading.deviceId, verification.providerId, reading.amountMinor, input.now],
      );
      await client.query("COMMIT");
      return {
        rideId: input.rideId,
        status: "completed",
        meterEvidence: verification,
        replayed: false,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
