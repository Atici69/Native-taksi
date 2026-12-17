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
