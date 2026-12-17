import type { Pool } from "pg";
import { validateDriverLocation, type LocationPolicy } from "./location.js";

export interface AuthenticatedLocationUpdate {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  recordedAt: Date;
}

export class PostgresDriverLocationRepository {
  constructor(private readonly pool: Pool, private readonly locationTtlSeconds = 60) {
    if (!Number.isInteger(locationTtlSeconds) || locationTtlSeconds < 15 || locationTtlSeconds > 300) {
      throw new RangeError("Driver location TTL must be between 15 and 300 seconds.");
    }
  }

  async setLocationConsent(authenticatedDriverId: string, granted: boolean): Promise<void> {
    if (!authenticatedDriverId.trim()) throw new TypeError("Authenticated driver identity is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (granted) {
        await client.query("INSERT INTO driver_location_consents (driver_user_id, granted_at, revoked_at, updated_at) VALUES ($1, now(), NULL, now()) ON CONFLICT (driver_user_id) DO UPDATE SET granted_at = now(), revoked_at = NULL, updated_at = now()", [authenticatedDriverId]);
      } else {
        await client.query("INSERT INTO driver_location_consents (driver_user_id, granted_at, revoked_at, updated_at) VALUES ($1, NULL, now(), now()) ON CONFLICT (driver_user_id) DO UPDATE SET granted_at = NULL, revoked_at = now(), updated_at = now()", [authenticatedDriverId]);
        await client.query("UPDATE driver_presence SET status = 'offline', changed_at = now() WHERE driver_user_id = $1", [authenticatedDriverId]);
        await client.query("DELETE FROM driver_live_locations WHERE driver_user_id = $1", [authenticatedDriverId]);
      }
      await client.query("INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1, $2, 'driver_location_consent', $1, jsonb_build_object('granted', $3::boolean))", [authenticatedDriverId, granted ? "driver.location_consent.granted" : "driver.location_consent.revoked", granted]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async setOnline(authenticatedDriverId: string, vehicleId: string): Promise<void> {
    if (!authenticatedDriverId.trim() || !vehicleId.trim()) throw new TypeError("Driver and vehicle are required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const eligible = await client.query("SELECT 1 FROM driver_applications da JOIN vehicles v ON v.driver_user_id = da.user_id JOIN user_roles ur ON ur.user_id = da.user_id AND ur.role = 'driver' JOIN driver_location_consents lc ON lc.driver_user_id = da.user_id AND lc.granted_at IS NOT NULL AND lc.revoked_at IS NULL WHERE da.user_id = $1 AND da.status = 'approved' AND v.id = $2 AND v.approval_status = 'approved' AND v.is_active = true LIMIT 1 FOR UPDATE OF da, v", [authenticatedDriverId, vehicleId]);
      if (eligible.rowCount !== 1) throw new Error("Driver, vehicle and location consent must all be approved before going online.");
      // Keep the lock order aligned with ride acceptance (presence, then wallet).
      await client.query("SELECT driver_user_id FROM driver_presence WHERE driver_user_id = $1 FOR UPDATE", [authenticatedDriverId]);
      const wallet = await client.query<{ id: string }>(
        "SELECT id FROM wallet_accounts WHERE owner_user_id = $1 AND account_kind = 'driver_available' AND is_active = true FOR UPDATE",
        [authenticatedDriverId],
      );
      const walletAccountId = wallet.rows[0]?.id;
      if (!walletAccountId) throw new Error("Driver wallet must be provisioned and active before going online.");
      const balance = await client.query<{ balance_minor: string }>(
        "SELECT COALESCE(sum(CASE direction WHEN 'credit' THEN amount_minor ELSE -amount_minor END), 0)::text AS balance_minor FROM wallet_entries WHERE account_id = $1",
        [walletAccountId],
      );
      const balanceMinor = Number(balance.rows[0]?.balance_minor ?? "0");
      if (!Number.isSafeInteger(balanceMinor) || balanceMinor <= 0) {
        throw new Error("Driver wallet balance must be positive before going online.");
      }
      await client.query("INSERT INTO driver_presence (driver_user_id, vehicle_id, status, changed_at) VALUES ($1, $2, 'online', now()) ON CONFLICT (driver_user_id) DO UPDATE SET vehicle_id = EXCLUDED.vehicle_id, status = 'online', changed_at = now()", [authenticatedDriverId, vehicleId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async setOffline(authenticatedDriverId: string): Promise<void> {
    if (!authenticatedDriverId.trim()) throw new TypeError("Authenticated driver identity is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const activeRide = await client.query("SELECT 1 FROM rides WHERE driver_user_id = $1 AND status IN ('accepted', 'driver_arrived', 'in_progress') LIMIT 1 FOR UPDATE", [authenticatedDriverId]);
      if (activeRide.rowCount) throw new Error("An active ride must be completed or cancelled before going offline.");
      await client.query("UPDATE driver_presence SET status = 'offline', changed_at = now() WHERE driver_user_id = $1", [authenticatedDriverId]);
      await client.query("DELETE FROM driver_live_locations WHERE driver_user_id = $1", [authenticatedDriverId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async updateLocation(authenticatedDriverId: string, update: AuthenticatedLocationUpdate, policy: LocationPolicy): Promise<void> {
    if (!authenticatedDriverId.trim()) throw new TypeError("Authenticated driver identity is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const eligibility = await client.query("SELECT 1 FROM driver_presence dp JOIN driver_location_consents lc ON lc.driver_user_id = dp.driver_user_id AND lc.granted_at IS NOT NULL AND lc.revoked_at IS NULL JOIN driver_applications da ON da.user_id = dp.driver_user_id AND da.status = 'approved' JOIN vehicles v ON v.id = dp.vehicle_id AND v.driver_user_id = dp.driver_user_id AND v.approval_status = 'approved' AND v.is_active = true WHERE dp.driver_user_id = $1 AND dp.status = 'online' LIMIT 1 FOR UPDATE OF dp", [authenticatedDriverId]);
      if (eligibility.rowCount !== 1) throw new Error("Only an online, approved driver with current location consent can publish location.");
      validateDriverLocation({ driverId: authenticatedDriverId, latitude: update.latitude, longitude: update.longitude, accuracyMeters: update.accuracyMeters, recordedAt: update.recordedAt, consentGranted: true, driverOnline: true }, policy);
      const result = await client.query("INSERT INTO driver_live_locations (driver_user_id, location, accuracy_meters, recorded_at, expires_at) VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $4, $5, $6) ON CONFLICT (driver_user_id) DO UPDATE SET location = EXCLUDED.location, accuracy_meters = EXCLUDED.accuracy_meters, recorded_at = EXCLUDED.recorded_at, expires_at = EXCLUDED.expires_at RETURNING driver_user_id", [authenticatedDriverId, update.longitude, update.latitude, update.accuracyMeters, update.recordedAt, new Date(update.recordedAt.getTime() + this.locationTtlSeconds * 1000)]);
      if (result.rowCount !== 1) throw new Error("Driver location was not saved.");
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async removeExpiredLocations(now: Date): Promise<number> {
    if (!Number.isFinite(now.getTime())) throw new TypeError("Valid cleanup time is required.");
    const result = await this.pool.query("DELETE FROM driver_live_locations WHERE expires_at <= $1", [now]);
    return result.rowCount ?? 0;
  }
}