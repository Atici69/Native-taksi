import type { Pool } from "pg";
import {
  validateDriverLocation,
  type DriverLocationUpdate,
  type LocationPolicy,
} from "./location.js";

export class PostgresDriverLocationRepository {
  constructor(
    private readonly pool: Pool,
    private readonly locationTtlSeconds = 60,
  ) {
    if (!Number.isInteger(locationTtlSeconds) || locationTtlSeconds < 15 || locationTtlSeconds > 300) {
      throw new RangeError("Driver location TTL must be between 15 and 300 seconds.");
    }
  }

  async setOnline(driverId: string, vehicleId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const eligible = await client.query(
        "SELECT 1 FROM driver_applications da JOIN vehicles v ON v.driver_user_id = da.user_id WHERE da.user_id = $1 AND da.status = 'approved' AND v.id = $2 AND v.approval_status = 'approved' AND v.is_active = true LIMIT 1 FOR UPDATE OF da, v",
        [driverId, vehicleId],
      );
      if (eligible.rowCount !== 1) {
        throw new Error("Only an approved driver with an approved active vehicle can go online.");
      }
      await client.query(
        "INSERT INTO driver_presence (driver_user_id, vehicle_id, status, changed_at) VALUES ($1, $2, 'online', now()) ON CONFLICT (driver_user_id) DO UPDATE SET vehicle_id = EXCLUDED.vehicle_id, status = 'online', changed_at = now()",
        [driverId, vehicleId],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async setOffline(driverId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE driver_presence SET status = 'offline', changed_at = now() WHERE driver_user_id = $1", [driverId]);
      await client.query("DELETE FROM driver_live_locations WHERE driver_user_id = $1", [driverId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async updateLocation(update: DriverLocationUpdate, policy: LocationPolicy): Promise<void> {
    validateDriverLocation(update, policy);
    const result = await this.pool.query(
      "INSERT INTO driver_live_locations (driver_user_id, location, accuracy_meters, recorded_at, expires_at) SELECT $1, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $4, $5, $6 WHERE EXISTS (SELECT 1 FROM driver_presence WHERE driver_user_id = $1 AND status = 'online') ON CONFLICT (driver_user_id) DO UPDATE SET location = EXCLUDED.location, accuracy_meters = EXCLUDED.accuracy_meters, recorded_at = EXCLUDED.recorded_at, expires_at = EXCLUDED.expires_at RETURNING driver_user_id",
      [update.driverId, update.longitude, update.latitude, update.accuracyMeters, update.recordedAt, new Date(update.recordedAt.getTime() + this.locationTtlSeconds * 1000)],
    );
    if (result.rowCount !== 1) {
      throw new Error("Driver must be online before publishing a location.");
    }
  }

  async removeExpiredLocations(now: Date): Promise<number> {
    const result = await this.pool.query("DELETE FROM driver_live_locations WHERE expires_at <= $1", [now]);
    return result.rowCount ?? 0;
  }
}