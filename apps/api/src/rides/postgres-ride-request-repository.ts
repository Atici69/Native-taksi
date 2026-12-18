import type { Pool } from "pg";
import { calculatePassengerServiceFee } from "../fees/passenger-service-fee.js";

export interface RideCoordinates {
  latitude: number;
  longitude: number;
}

export interface RideRequestReceipt {
  rideId: string;
  status: "requested";
  requestedAt: Date;
  dispatchExpiresAt: Date;
  replayed: boolean;
}

function validatePoint(point: RideCoordinates, label: string): void {
  if (!Number.isFinite(point.latitude) || point.latitude < -90 || point.latitude > 90 ||
    !Number.isFinite(point.longitude) || point.longitude < -180 || point.longitude > 180) {
    throw new RangeError(`${label} coordinates are invalid.`);
  }
}

export class PostgresRideRequestRepository {
  constructor(private readonly pool: Pool) {}

  async createRideRequest(input: {
    authenticatedPassengerId: string;
    pickup: RideCoordinates;
    destination?: RideCoordinates;
    idempotencyKey: string;
    now: Date;
  }): Promise<RideRequestReceipt> {
    if (!input.authenticatedPassengerId.trim() ||
      !input.idempotencyKey.trim() || input.idempotencyKey.length > 128 ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Ride request command is invalid.");
    }
    validatePoint(input.pickup, "Pickup");
    if (input.destination) validatePoint(input.destination, "Destination");

    const dispatchExpiresAt = new Date(input.now.getTime() + 90_000);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["ride-key:" + input.idempotencyKey]);
      const role = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'passenger' LIMIT 1",
        [input.authenticatedPassengerId],
      );
      if (role.rowCount !== 1) throw new Error("Only a passenger account can request a ride.");

      const existing = await client.query<{
        id: string;
        passenger_user_id: string;
        requested_at: Date;
        dispatch_expires_at: Date;
        status: string;
        pickup_distance: string;
        destination_matches: boolean;
      }>(
        "SELECT id::text, passenger_user_id::text, requested_at, dispatch_expires_at, status::text, ST_Distance(pickup_location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography)::text AS pickup_distance, CASE WHEN $4::boolean = false THEN destination_location IS NULL ELSE destination_location IS NOT NULL AND ST_DWithin(destination_location, ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography, 1) END AS destination_matches FROM rides WHERE request_idempotency_key = $3 FOR UPDATE",
        [input.pickup.latitude, input.pickup.longitude, input.idempotencyKey, Boolean(input.destination), input.destination?.longitude ?? null, input.destination?.latitude ?? null],
      );
      const prior = existing.rows[0];
      if (prior) {
        const samePickup = Number(prior.pickup_distance) <= 1;
        if (prior.passenger_user_id !== input.authenticatedPassengerId ||
          !samePickup || !prior.destination_matches) {
          throw new Error("Idempotency key was already used for a different ride request.");
        }
        if (prior.status !== "requested") {
          throw new Error("This ride request has already moved to another state.");
        }
        await client.query("COMMIT");
        return {
          rideId: prior.id,
          status: "requested",
          requestedAt: prior.requested_at,
          dispatchExpiresAt: prior.dispatch_expires_at,
          replayed: true,
        };
      }

      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["passenger:" + input.authenticatedPassengerId]);
      const active = await client.query("SELECT 1 FROM rides WHERE passenger_user_id = $1 AND status IN ('requested', 'accepted', 'driver_arrived', 'in_progress') LIMIT 1", [input.authenticatedPassengerId]);
      if (active.rowCount) throw new Error("Passenger already has an active ride request.");

      const feeSettingsResult = await client.query<{
        enabled: boolean;
        amount_minor: string;
        vat_rate_bps: number;
        version: number;
      }>(
        "SELECT enabled, amount_minor::text, vat_rate_bps, version FROM passenger_service_fee_settings WHERE singleton_id = 1 FOR SHARE",
      );
      const feeSettings = feeSettingsResult.rows[0];
      if (!feeSettings) throw new Error("Passenger service fee settings are not initialized.");
      const feeSnapshot = calculatePassengerServiceFee({
        enabled: feeSettings.enabled,
        amountMinor: Number(feeSettings.amount_minor),
        vatRateBps: feeSettings.vat_rate_bps,
        version: feeSettings.version,
      });

      const inserted = await client.query<{
        id: string;
        requested_at: Date;
        dispatch_expires_at: Date;
      }>(
        "INSERT INTO rides (passenger_user_id, status, pickup_location, destination_location, requested_at, dispatch_expires_at, request_idempotency_key, passenger_service_fee_enabled_snapshot, passenger_service_fee_config_version, passenger_service_fee_vat_rate_bps_snapshot, passenger_service_fee_base_minor, passenger_service_fee_vat_minor, passenger_service_fee_total_minor, passenger_service_fee_currency) VALUES ($1, 'requested', ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, CASE WHEN $4::boolean THEN ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography ELSE NULL END, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id::text, requested_at, dispatch_expires_at",
        [
          input.authenticatedPassengerId,
          input.pickup.longitude,
          input.pickup.latitude,
          Boolean(input.destination),
          input.destination?.longitude ?? null,
          input.destination?.latitude ?? null,
          input.now,
          dispatchExpiresAt,
          input.idempotencyKey,
          feeSnapshot.enabled,
          feeSnapshot.configVersion,
          feeSnapshot.vatRateBps,
          feeSnapshot.baseMinor,
          feeSnapshot.vatMinor,
          feeSnapshot.totalMinor,
          feeSnapshot.currency,
        ],
      );
      const created = inserted.rows[0];
      if (!created) throw new Error("Ride request could not be created.");

      await client.query(
        "INSERT INTO ride_events (ride_id, actor_user_id, previous_status, next_status, idempotency_key, event_data, occurred_at) VALUES ($1, $2, NULL, 'requested', $3, jsonb_build_object('dispatchExpiresAt', $4::timestamptz), $5)",
        [created.id, input.authenticatedPassengerId, input.idempotencyKey, dispatchExpiresAt, input.now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'ride.requested', 'ride', $2, jsonb_build_object('dispatchExpiresAt', $3::timestamptz), $4)",
        [input.authenticatedPassengerId, created.id, dispatchExpiresAt, input.now],
      );
      await client.query("COMMIT");
      return {
        rideId: created.id,
        status: "requested",
        requestedAt: created.requested_at,
        dispatchExpiresAt: created.dispatch_expires_at,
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
