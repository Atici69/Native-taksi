import type { Pool } from "pg";

export interface AcceptedRide {
  rideId: string;
  driverId: string;
  vehicleId: string;
  status: "accepted" | "driver_arrived" | "in_progress" | "completed";
  acceptedAt: Date;
  replayed: boolean;
}

export class PostgresRideDispatchRepository {
  constructor(private readonly pool: Pool) {}

  async dispatchPendingRides(now: Date, batchSize = 25): Promise<number> {
    if (!Number.isFinite(now.getTime()) || !Number.isInteger(batchSize) ||
      batchSize < 1 || batchSize > 100) {
      throw new TypeError("Dispatch worker batch is invalid.");
    }
    const pending = await this.pool.query<{ id: string }>(
      "SELECT id::text FROM rides WHERE status = 'requested' AND dispatch_expires_at > $1 ORDER BY requested_at ASC LIMIT $2",
      [now, batchSize],
    );
    let createdOffers = 0;
    for (const ride of pending.rows) {
      createdOffers += await this.createOffersForRide(ride.id, now);
    }
    return createdOffers;
  }

  async listActiveOffers(driverId: string, now: Date, limit = 30): Promise<Array<{
    rideId: string;
    expiresAt: Date;
    distanceMeters: number;
    pickup: { latitude: number; longitude: number };
    destination: { latitude: number; longitude: number } | null;
    requestedAt: Date;
    estimatedFareMinor: number | null;
  }>> {
    if (!driverId.trim() || !Number.isFinite(now.getTime()) ||
      !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("Driver offer query is invalid.");
    }
    const result = await this.pool.query<{
      ride_id: string;
      expires_at: Date;
      distance_meters: string;
      pickup_latitude: string;
      pickup_longitude: string;
      destination_latitude: string | null;
      destination_longitude: string | null;
      requested_at: Date;
      estimated_fare_minor: string | null;
    }>(
      "SELECT r.id::text AS ride_id, o.expires_at, ST_Distance(loc.location, r.pickup_location)::text AS distance_meters, ST_Y(r.pickup_location::geometry)::text AS pickup_latitude, ST_X(r.pickup_location::geometry)::text AS pickup_longitude, ST_Y(r.destination_location::geometry)::text AS destination_latitude, ST_X(r.destination_location::geometry)::text AS destination_longitude, r.requested_at, r.estimated_fare_minor::text FROM ride_dispatch_offers o JOIN rides r ON r.id = o.ride_id JOIN driver_live_locations loc ON loc.driver_user_id = o.driver_user_id AND loc.expires_at > $2 WHERE o.driver_user_id = $1 AND o.status = 'offered' AND o.expires_at > $2 AND r.status = 'requested' ORDER BY o.offered_at DESC LIMIT $3",
      [driverId, now, limit],
    );
    return result.rows.map((row) => ({
      rideId: row.ride_id,
      expiresAt: row.expires_at,
      distanceMeters: Math.round(Number(row.distance_meters)),
      pickup: { latitude: Number(row.pickup_latitude), longitude: Number(row.pickup_longitude) },
      destination: row.destination_latitude === null || row.destination_longitude === null
        ? null
        : { latitude: Number(row.destination_latitude), longitude: Number(row.destination_longitude) },
      requestedAt: row.requested_at,
      estimatedFareMinor: row.estimated_fare_minor === null ? null : Number(row.estimated_fare_minor),
    }));
  }

  async createOffersForRide(rideId: string, now: Date, maxDrivers = 20): Promise<number> {
    if (!rideId.trim() || !Number.isFinite(now.getTime()) ||
      !Number.isInteger(maxDrivers) || maxDrivers < 1 || maxDrivers > 50) {
      throw new TypeError("Ride dispatch command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const rideResult = await client.query<{ latitude: string; longitude: string; expires_at: Date }>(
        "SELECT ST_Y(pickup_location::geometry)::text AS latitude, ST_X(pickup_location::geometry)::text AS longitude, COALESCE(dispatch_expires_at, $2 + interval '90 seconds') AS expires_at FROM rides WHERE id = $1 AND status = 'requested' AND (dispatch_expires_at IS NULL OR dispatch_expires_at > $2) FOR UPDATE",
        [rideId, now],
      );
      const ride = rideResult.rows[0];
      if (!ride) {
        await client.query("COMMIT");
        return 0;
      }
      const candidates = await client.query<{
        driver_id: string;
        vehicle_id: string;
        distance_meters: string;
        preferred_language: "tr" | "en" | "ar";
      }>(
        "SELECT dp.driver_user_id::text AS driver_id, dp.vehicle_id::text AS vehicle_id, ST_Distance(loc.location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography)::text AS distance_meters, u.preferred_language FROM driver_presence dp JOIN driver_applications da ON da.user_id = dp.driver_user_id AND da.status = 'approved' JOIN user_roles ur ON ur.user_id = dp.driver_user_id AND ur.role = 'driver' JOIN driver_location_consents lc ON lc.driver_user_id = dp.driver_user_id AND lc.granted_at IS NOT NULL AND lc.revoked_at IS NULL JOIN vehicles v ON v.id = dp.vehicle_id AND v.driver_user_id = dp.driver_user_id AND v.approval_status = 'approved' AND v.is_active = true JOIN driver_live_locations loc ON loc.driver_user_id = dp.driver_user_id AND loc.expires_at > $3 JOIN app_users u ON u.id = dp.driver_user_id AND u.is_active = true JOIN wallet_account_balances wb ON wb.owner_user_id = dp.driver_user_id AND wb.account_kind = 'driver_available' AND wb.balance_minor > 0 WHERE dp.status = 'online' AND NOT EXISTS (SELECT 1 FROM rides active WHERE active.driver_user_id = dp.driver_user_id AND active.status IN ('accepted', 'driver_arrived', 'in_progress')) AND ST_DWithin(loc.location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, 3000) ORDER BY ST_Distance(loc.location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography), dp.driver_user_id LIMIT $4",
        [Number(ride.latitude), Number(ride.longitude), now, maxDrivers],
      );

      let created = 0;
      for (const candidate of candidates.rows) {
        const offer = await client.query<{ id: string }>(
          "INSERT INTO ride_dispatch_offers (ride_id, driver_user_id, vehicle_id, status, offered_at, expires_at) VALUES ($1, $2, $3, 'offered', $4, $5) ON CONFLICT (ride_id, driver_user_id) DO NOTHING RETURNING id::text",
          [rideId, candidate.driver_id, candidate.vehicle_id, now, ride.expires_at],
        );
        if (offer.rowCount !== 1) continue;
        created++;

        const variables = JSON.stringify({
          rideId,
          distanceMeters: Math.round(Number(candidate.distance_meters)),
        });
        await client.query(
          "INSERT INTO notification_outbox (idempotency_key, recipient_user_id, channel, template_key, language, template_variables) VALUES ($1, $2, 'in_app', 'ride.request.new', $3, $4::jsonb) ON CONFLICT (idempotency_key) DO NOTHING",
          ["ride-offer-inapp:" + rideId + ":" + candidate.driver_id, candidate.driver_id, candidate.preferred_language, variables],
        );
        await client.query(
          "INSERT INTO notification_outbox (idempotency_key, recipient_user_id, channel, template_key, language, template_variables) SELECT $1, $2, 'push', 'ride.request.new', $3, $4::jsonb WHERE NOT EXISTS (SELECT 1 FROM user_notification_preferences WHERE user_id = $2 AND channel = 'push' AND is_enabled = false) ON CONFLICT (idempotency_key) DO NOTHING",
          ["ride-offer-push:" + rideId + ":" + candidate.driver_id, candidate.driver_id, candidate.preferred_language, variables],
        );
      }
      await client.query("COMMIT");
      return created;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async acceptRide(input: {
    rideId: string;
    authenticatedDriverId: string;
    idempotencyKey: string;
    now: Date;
  }): Promise<AcceptedRide> {
    if (!input.rideId.trim() || !input.authenticatedDriverId.trim() ||
      !input.idempotencyKey.trim() || input.idempotencyKey.length > 128 ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Ride acceptance command is invalid.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const presence = await client.query<{ vehicle_id: string }>(
        "SELECT dp.vehicle_id FROM driver_presence dp JOIN driver_location_consents lc ON lc.driver_user_id = dp.driver_user_id AND lc.granted_at IS NOT NULL AND lc.revoked_at IS NULL JOIN driver_applications da ON da.user_id = dp.driver_user_id AND da.status = 'approved' JOIN user_roles ur ON ur.user_id = dp.driver_user_id AND ur.role = 'driver' JOIN vehicles v ON v.id = dp.vehicle_id AND v.driver_user_id = dp.driver_user_id AND v.approval_status = 'approved' AND v.is_active = true WHERE dp.driver_user_id = $1 AND dp.status = 'online' LIMIT 1 FOR UPDATE OF dp",
        [input.authenticatedDriverId],
      );
      const vehicleId = presence.rows[0]?.vehicle_id;
      if (!vehicleId) throw new Error("Driver is not eligible or online.");

      const existingEvent = await client.query<{
        actor_user_id: string | null;
        next_status: string;
      }>(
        "SELECT actor_user_id::text, next_status::text FROM ride_events WHERE ride_id = $1 AND idempotency_key = $2 LIMIT 1",
        [input.rideId, input.idempotencyKey],
      );
      if (existingEvent.rows[0]) {
        if (existingEvent.rows[0].actor_user_id !== input.authenticatedDriverId ||
          existingEvent.rows[0].next_status !== "accepted") {
          throw new Error("Idempotency key was already used for a different ride action.");
        }
        const accepted = await client.query<{ vehicle_id: string; accepted_at: Date; status: AcceptedRide["status"] }>(
          "SELECT vehicle_id::text, accepted_at, status::text AS status FROM rides WHERE id = $1 AND driver_user_id = $2 AND status IN ('accepted', 'driver_arrived', 'in_progress', 'completed')",
          [input.rideId, input.authenticatedDriverId],
        );
        const row = accepted.rows[0];
        if (!row) throw new Error("Previously accepted ride is no longer available.");
        await client.query("COMMIT");
        return {
          rideId: input.rideId,
          driverId: input.authenticatedDriverId,
          vehicleId: row.vehicle_id,
          status: row.status,
          acceptedAt: row.accepted_at,
          replayed: true,
        };
      }

      const offerResult = await client.query<{ vehicle_id: string }>(
        "SELECT vehicle_id::text FROM ride_dispatch_offers WHERE ride_id = $1 AND driver_user_id = $2 AND status = 'offered' AND expires_at > $3 FOR UPDATE",
        [input.rideId, input.authenticatedDriverId, input.now],
      );
      if (offerResult.rows[0]?.vehicle_id !== vehicleId) {
        throw new Error("Driver has no active offer for this ride.");
      }

      const walletAccount = await client.query<{ id: string }>(
        "SELECT id FROM wallet_accounts WHERE owner_user_id = $1 AND account_kind = 'driver_available' AND is_active = true FOR UPDATE",
        [input.authenticatedDriverId],
      );
      if (!walletAccount.rows[0]) throw new Error("Driver wallet is not configured.");
      const walletBalance = await client.query<{ balance_minor: string }>(
        "SELECT balance_minor::text FROM wallet_account_balances WHERE account_id = $1",
        [walletAccount.rows[0].id],
      );
      if (!walletBalance.rows[0] || !Number.isSafeInteger(Number(walletBalance.rows[0].balance_minor)) ||
        Number(walletBalance.rows[0].balance_minor) <= 0) {
        throw new Error("Driver wallet balance must be positive to accept a new ride.");
      }

      const activeRide = await client.query(
        "SELECT 1 FROM rides WHERE driver_user_id = $1 AND status IN ('accepted', 'driver_arrived', 'in_progress') LIMIT 1",
        [input.authenticatedDriverId],
      );
      if (activeRide.rowCount) throw new Error("Driver already has an active ride.");

      const ride = await client.query<{ passenger_user_id: string; status: string }>(
        "SELECT passenger_user_id::text, status::text FROM rides WHERE id = $1 AND (dispatch_expires_at IS NULL OR dispatch_expires_at > $2) FOR UPDATE",
        [input.rideId, input.now],
      );
      const rideRow = ride.rows[0];
      if (!rideRow || rideRow.status !== "requested") throw new Error("Ride is no longer available for acceptance.");
      if (rideRow.passenger_user_id === input.authenticatedDriverId) throw new Error("A passenger cannot accept their own ride.");

      const updated = await client.query<{ accepted_at: Date }>(
        "UPDATE rides SET status = 'accepted', driver_user_id = $2, vehicle_id = $3, accepted_at = $4, version = version + 1 WHERE id = $1 AND status = 'requested' RETURNING accepted_at",
        [input.rideId, input.authenticatedDriverId, vehicleId, input.now],
      );
      const acceptedAt = updated.rows[0]?.accepted_at;
      if (!acceptedAt) throw new Error("Ride acceptance lost a concurrent state transition.");

      await client.query(
        "UPDATE ride_dispatch_offers SET status = 'accepted', responded_at = $3 WHERE ride_id = $1 AND driver_user_id = $2 AND status = 'offered'",
        [input.rideId, input.authenticatedDriverId, input.now],
      );
      await client.query(
        "UPDATE ride_dispatch_offers SET status = 'expired', responded_at = $2 WHERE ride_id = $1 AND driver_user_id <> $3 AND status = 'offered'",
        [input.rideId, input.now, input.authenticatedDriverId],
      );
      await client.query(
        "INSERT INTO ride_events (ride_id, actor_user_id, previous_status, next_status, idempotency_key, event_data) VALUES ($1, $2, 'requested', 'accepted', $3, jsonb_build_object('vehicleId', $4::text))",
        [input.rideId, input.authenticatedDriverId, input.idempotencyKey, vehicleId],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1, 'ride.accepted', 'ride', $2, jsonb_build_object('vehicleId', $3::text))",
        [input.authenticatedDriverId, input.rideId, vehicleId],
      );
      await client.query("COMMIT");
      return {
        rideId: input.rideId,
        driverId: input.authenticatedDriverId,
        vehicleId,
        status: "accepted",
        acceptedAt,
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
