import type { Pool } from "pg";
import { PostgresDriverServiceFeeRepository } from "../fees/postgres-driver-service-fee-repository.js";

export interface RideSummary {
  rideId: string;
  status: string;
  passengerUserId: string;
  driverUserId: string | null;
  vehicleId: string | null;
  pickup: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number } | null;
  requestedAt: Date;
  acceptedAt: Date | null;
  arrivedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  meterFareMinor: number | null;
  meterFareCurrency: "TRY" | null;
  passengerServiceFee: {
    baseMinor: number;
    vatRateBps: number;
    vatMinor: number;
    totalMinor: number;
    currency: "TRY";
  } | null;
}

export class PostgresRideLifecycleRepository {
  constructor(
    private readonly pool: Pool,
    private readonly driverServiceFee?: PostgresDriverServiceFeeRepository,
  ) {}

  async markDriverArrived(input: {
    rideId: string;
    authenticatedDriverId: string;
    idempotencyKey: string;
    now: Date;
  }): Promise<{ rideId: string; status: "driver_arrived"; replayed: boolean }> {
    this.validateTransitionInput(input);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const prior = await client.query(
        "SELECT 1 FROM ride_events WHERE ride_id = $1 AND idempotency_key = $2 AND next_status = 'driver_arrived' AND actor_user_id = $3",
        [input.rideId, input.idempotencyKey, input.authenticatedDriverId],
      );
      if (prior.rowCount === 1) {
        await client.query("COMMIT");
        return { rideId: input.rideId, status: "driver_arrived", replayed: true };
      }
      const ride = await client.query<{ status: string; distance_meters: string }>(
        "SELECT r.status::text, ST_Distance(r.pickup_location, loc.location)::text AS distance_meters FROM rides r JOIN driver_live_locations loc ON loc.driver_user_id = r.driver_user_id AND loc.expires_at > $3 WHERE r.id = $1 AND r.driver_user_id = $2 FOR UPDATE OF r",
        [input.rideId, input.authenticatedDriverId, input.now],
      );
      const row = ride.rows[0];
      if (!row || row.status !== "accepted") throw new Error("Only the assigned driver can arrive for an accepted ride.");
      if (Number(row.distance_meters) > 200) throw new Error("Driver must be within 200 meters of pickup.");
      await client.query(
        "UPDATE rides SET status = 'driver_arrived', arrived_at = $2, version = version + 1 WHERE id = $1 AND status = 'accepted'",
        [input.rideId, input.now],
      );
      await this.writeEvent(client, input.rideId, input.authenticatedDriverId, "accepted", "driver_arrived", input.idempotencyKey, input.now);
      await client.query("COMMIT");
      return { rideId: input.rideId, status: "driver_arrived", replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async startRide(input: {
    rideId: string;
    authenticatedDriverId: string;
    idempotencyKey: string;
    now: Date;
  }): Promise<{ rideId: string; status: "in_progress"; replayed: boolean }> {
    this.validateTransitionInput(input);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const prior = await client.query(
        "SELECT 1 FROM ride_events WHERE ride_id = $1 AND idempotency_key = $2 AND next_status = 'in_progress' AND actor_user_id = $3",
        [input.rideId, input.idempotencyKey, input.authenticatedDriverId],
      );
      if (prior.rowCount === 1) {
        await client.query("COMMIT");
        return { rideId: input.rideId, status: "in_progress", replayed: true };
      }
      const ride = await client.query<{ status: string; vehicle_id: string | null }>(
        "SELECT status::text, vehicle_id::text FROM rides WHERE id = $1 AND driver_user_id = $2 FOR UPDATE",
        [input.rideId, input.authenticatedDriverId],
      );
      const row = ride.rows[0];
      if (!row || row.status !== "driver_arrived" || !row.vehicle_id) {
        throw new Error("Only the assigned driver can start a ride after arriving.");
      }
      const meterDevice = await client.query(
        "SELECT 1 FROM meter_devices WHERE vehicle_id = $1 AND status = 'active' AND valid_from <= $2 AND (valid_until IS NULL OR valid_until > $2) LIMIT 1",
        [row.vehicle_id, input.now],
      );
      if (meterDevice.rowCount !== 1) {
        throw new Error("An approved active taximeter/Taxi Financial Device is required to start the ride.");
      }
      const feeSettings = this.driverServiceFee
        ? await this.driverServiceFee.getSettingsForRideStart(client)
        : { enabled: false, version: 1, rateBps: 1000, vatRateBps: 0 };
      const updated = await client.query(
        "UPDATE rides SET status = 'in_progress', started_at = $2, version = version + 1, driver_service_fee_enabled_snapshot = $3, driver_service_fee_config_version = $4, driver_service_fee_rate_bps_snapshot = $5, driver_service_fee_vat_rate_bps_snapshot = $6 WHERE id = $1 AND status = 'driver_arrived'",
        [input.rideId, input.now, feeSettings.enabled, feeSettings.version, feeSettings.rateBps, feeSettings.vatRateBps],
      );
      if (updated.rowCount !== 1) throw new Error("Ride start lost a concurrent state transition.");
      await this.writeEvent(client, input.rideId, input.authenticatedDriverId, "driver_arrived", "in_progress", input.idempotencyKey, input.now);
      await client.query("COMMIT");
      return { rideId: input.rideId, status: "in_progress", replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async cancelRide(input: {
    rideId: string;
    authenticatedActorId: string;
    idempotencyKey: string;
    reason: string;
    now: Date;
  }): Promise<{ rideId: string; status: "cancelled"; replayed: boolean }> {
    this.validateTransitionInput({
      rideId: input.rideId,
      authenticatedDriverId: input.authenticatedActorId,
      idempotencyKey: input.idempotencyKey,
      now: input.now,
    });
    const reason = input.reason.trim();
    if (!reason || reason.length > 500) throw new TypeError("A cancellation reason is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const prior = await client.query(
        "SELECT 1 FROM ride_events WHERE ride_id = $1 AND idempotency_key = $2 AND next_status = 'cancelled' AND actor_user_id = $3",
        [input.rideId, input.idempotencyKey, input.authenticatedActorId],
      );
      if (prior.rowCount === 1) {
        await client.query("COMMIT");
        return { rideId: input.rideId, status: "cancelled", replayed: true };
      }
      const ride = await client.query<{ status: string; passenger_user_id: string; driver_user_id: string | null }>(
        "SELECT status::text, passenger_user_id::text, driver_user_id::text FROM rides WHERE id = $1 FOR UPDATE",
        [input.rideId],
      );
      const row = ride.rows[0];
      if (!row || !["requested", "accepted", "driver_arrived"].includes(row.status) ||
        (input.authenticatedActorId !== row.passenger_user_id && input.authenticatedActorId !== row.driver_user_id)) {
        throw new Error("Only a ride participant can cancel before the trip starts.");
      }
      const updated = await client.query(
        "UPDATE rides SET status = 'cancelled', cancelled_at = $2, cancellation_reason = $3, version = version + 1 WHERE id = $1 AND status IN ('requested', 'accepted', 'driver_arrived')",
        [input.rideId, input.now, reason],
      );
      if (updated.rowCount !== 1) throw new Error("Ride cancellation lost a concurrent state transition.");
      await client.query(
        "UPDATE ride_dispatch_offers SET status = 'expired', responded_at = $2 WHERE ride_id = $1 AND status = 'offered'",
        [input.rideId, input.now],
      );
      await this.writeEvent(client, input.rideId, input.authenticatedActorId, row.status, "cancelled", input.idempotencyKey, input.now, { reason });
      await client.query("COMMIT");
      return { rideId: input.rideId, status: "cancelled", replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getRide(rideId: string, authenticatedUserId: string): Promise<RideSummary | null> {
    const result = await this.pool.query<{
      id: string;
      status: string;
      passenger_user_id: string;
      driver_user_id: string | null;
      vehicle_id: string | null;
      pickup_latitude: string;
      pickup_longitude: string;
      destination_latitude: string | null;
      destination_longitude: string | null;
      requested_at: Date;
      accepted_at: Date | null;
      arrived_at: Date | null;
      started_at: Date | null;
      completed_at: Date | null;
      meter_fare_minor: string | null;
      meter_fare_currency: "TRY" | null;
      passenger_service_fee_enabled: boolean | null;
      passenger_service_fee_base_minor: string | null;
      passenger_service_fee_vat_rate_bps: number | null;
      passenger_service_fee_vat_minor: string | null;
      passenger_service_fee_total_minor: string | null;
    }>(
      "SELECT r.id::text, r.status::text, r.passenger_user_id::text, r.driver_user_id::text, r.vehicle_id::text, ST_Y(r.pickup_location::geometry)::text AS pickup_latitude, ST_X(r.pickup_location::geometry)::text AS pickup_longitude, ST_Y(r.destination_location::geometry)::text AS destination_latitude, ST_X(r.destination_location::geometry)::text AS destination_longitude, r.requested_at, r.accepted_at, r.arrived_at, r.started_at, r.completed_at, r.meter_fare_minor::text, r.meter_fare_currency, COALESCE(fee.enabled, r.passenger_service_fee_enabled_snapshot) AS passenger_service_fee_enabled, COALESCE(fee.base_minor::text, r.passenger_service_fee_base_minor::text) AS passenger_service_fee_base_minor, COALESCE(fee.vat_rate_bps, r.passenger_service_fee_vat_rate_bps_snapshot) AS passenger_service_fee_vat_rate_bps, COALESCE(fee.vat_minor::text, r.passenger_service_fee_vat_minor::text) AS passenger_service_fee_vat_minor, COALESCE(fee.total_minor::text, r.passenger_service_fee_total_minor::text) AS passenger_service_fee_total_minor FROM rides r LEFT JOIN ride_passenger_service_fee_snapshots fee ON fee.ride_id = r.id WHERE r.id = $1 AND (r.passenger_user_id = $2 OR r.driver_user_id = $2)",
      [rideId, authenticatedUserId],
    );
    const row = result.rows[0];
    if (!row) return null;
    let passengerServiceFee: RideSummary["passengerServiceFee"] = null;
    if (row.passenger_service_fee_enabled === true) {
      const baseMinor = Number(row.passenger_service_fee_base_minor);
      const vatMinor = Number(row.passenger_service_fee_vat_minor);
      const totalMinor = Number(row.passenger_service_fee_total_minor);
      if (![baseMinor, vatMinor, totalMinor].every(Number.isSafeInteger)) {
        throw new RangeError("Passenger service fee snapshot exceeds the supported monetary range.");
      }
      passengerServiceFee = {
        baseMinor,
        vatRateBps: row.passenger_service_fee_vat_rate_bps ?? 0,
        vatMinor,
        totalMinor,
        currency: "TRY",
      };
    }
    return {
      rideId: row.id,
      status: row.status,
      passengerUserId: row.passenger_user_id,
      driverUserId: row.driver_user_id,
      vehicleId: row.vehicle_id,
      pickup: { latitude: Number(row.pickup_latitude), longitude: Number(row.pickup_longitude) },
      destination: row.destination_latitude === null || row.destination_longitude === null
        ? null
        : { latitude: Number(row.destination_latitude), longitude: Number(row.destination_longitude) },
      requestedAt: row.requested_at,
      acceptedAt: row.accepted_at,
      arrivedAt: row.arrived_at,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      meterFareMinor: row.meter_fare_minor === null ? null : Number(row.meter_fare_minor),
      meterFareCurrency: row.meter_fare_currency,
      passengerServiceFee,
    };
  }

  async listRides(authenticatedUserId: string, limit = 30): Promise<RideSummary[]> {
    if (!authenticatedUserId.trim() || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("Ride history query is invalid.");
    }
    const result = await this.pool.query<{ id: string }>(
      "SELECT id::text FROM rides WHERE passenger_user_id = $1 OR driver_user_id = $1 ORDER BY requested_at DESC LIMIT $2",
      [authenticatedUserId, limit],
    );
    const rides = await Promise.all(result.rows.map((row) => this.getRide(row.id, authenticatedUserId)));
    return rides.filter((ride): ride is RideSummary => ride !== null);
  }

  private validateTransitionInput(input: {
    rideId: string;
    authenticatedDriverId: string;
    idempotencyKey: string;
    now: Date;
  }): void {
    if (!input.rideId.trim() || !input.authenticatedDriverId.trim() ||
      !input.idempotencyKey.trim() || input.idempotencyKey.length > 128 ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Ride status transition command is invalid.");
    }
  }

  private async writeEvent(
    client: import("pg").PoolClient,
    rideId: string,
    actorId: string,
    previousStatus: string,
    nextStatus: string,
    idempotencyKey: string,
    now: Date,
    eventData: Record<string, unknown> = {},
  ): Promise<void> {
    await client.query(
      "INSERT INTO ride_events (ride_id, actor_user_id, previous_status, next_status, idempotency_key, event_data, occurred_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)",
      [rideId, actorId, previousStatus, nextStatus, idempotencyKey, JSON.stringify(eventData), now],
    );
    await client.query(
      "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, $2, 'ride', $3, $4::jsonb, $5)",
      [actorId, "ride." + nextStatus, rideId, JSON.stringify(eventData), now],
    );
  }
}
