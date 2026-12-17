import type { Pool } from "pg";

export interface AcceptRideCommand {
  rideId: string;
  driverId: string;
  vehicleId: string;
  idempotencyKey: string;
}

export type RideStatus = "requested" | "accepted" | "driver_arrived" | "in_progress" | "completed" | "cancelled";

export interface AcceptedRide {
  rideId: string;
  driverId: string;
  vehicleId: string;
  status: RideStatus;
  acceptedAt: Date;
}

export class PostgresRideAcceptanceRepository {
  constructor(private readonly pool: Pool) {}

  async accept(command: AcceptRideCommand): Promise<AcceptedRide> {
    if (!command.rideId.trim() || !command.driverId.trim() || !command.vehicleId.trim() ||
      !command.idempotencyKey.trim() || command.idempotencyKey.length > 128) {
      throw new TypeError("Ride acceptance command is invalid.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query<{ event_data: { driverId?: string; vehicleId?: string } }>(
        "SELECT event_data FROM ride_events WHERE ride_id = $1 AND idempotency_key = $2 LIMIT 1",
        [command.rideId, command.idempotencyKey],
      );
      if (existing.rows[0]) {
        const data = existing.rows[0].event_data;
        if (data.driverId !== command.driverId || data.vehicleId !== command.vehicleId) {
          throw new Error("Idempotency key was already used for another ride acceptance.");
        }
        const current = await client.query<{ id: string; driver_user_id: string; vehicle_id: string; accepted_at: Date; status: RideStatus }>(
          "SELECT id::text, driver_user_id::text, vehicle_id::text, accepted_at, status FROM rides WHERE id = $1",
          [command.rideId],
        );
        const row = current.rows[0];
        if (!row) throw new Error("Previously accepted ride is no longer available.");
        await client.query("COMMIT");
        return { rideId: row.id, driverId: row.driver_user_id, vehicleId: row.vehicle_id, status: row.status, acceptedAt: row.accepted_at };
      }

      const eligible = await client.query(
        "SELECT p.driver_user_id FROM driver_presence p JOIN driver_applications da ON da.user_id = p.driver_user_id AND da.status = 'approved' JOIN vehicles v ON v.id = p.vehicle_id AND v.driver_user_id = p.driver_user_id AND v.approval_status = 'approved' AND v.is_active = true JOIN wallet_account_balances wb ON wb.owner_user_id = p.driver_user_id AND wb.account_kind = 'driver_available' WHERE p.driver_user_id = $1 AND p.vehicle_id = $2 AND p.status = 'online' AND wb.balance_minor > 0 AND NOT EXISTS (SELECT 1 FROM rides active WHERE active.driver_user_id = p.driver_user_id AND active.status IN ('accepted', 'driver_arrived', 'in_progress')) FOR UPDATE OF p, v",
        [command.driverId, command.vehicleId],
      );
      if (eligible.rowCount !== 1) {
        throw new Error("Driver is not eligible to accept a new ride.");
      }

      const updated = await client.query<{ id: string; driver_user_id: string; vehicle_id: string; accepted_at: Date }>(
        "UPDATE rides SET status = 'accepted', driver_user_id = $2, vehicle_id = $3, accepted_at = now(), version = version + 1 WHERE id = $1 AND status = 'requested' AND (dispatch_expires_at IS NULL OR dispatch_expires_at > now()) RETURNING id::text, driver_user_id::text, vehicle_id::text, accepted_at",
        [command.rideId, command.driverId, command.vehicleId],
      );
      const row = updated.rows[0];
      if (!row) throw new Error("Ride is no longer available for acceptance.");

      await client.query(
        "INSERT INTO ride_events (ride_id, actor_user_id, previous_status, next_status, idempotency_key, event_data) VALUES ($1, $2, 'requested', 'accepted', $3, $4::jsonb)",
        [command.rideId, command.driverId, command.idempotencyKey, JSON.stringify({ driverId: command.driverId, vehicleId: command.vehicleId })],
      );
      await client.query("COMMIT");
      return { rideId: row.id, driverId: row.driver_user_id, vehicleId: row.vehicle_id, status: "accepted", acceptedAt: row.accepted_at };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}