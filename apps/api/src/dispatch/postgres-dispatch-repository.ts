import type { Pool } from "pg";

export interface NearbyDriver {
  driverId: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  walletBalanceMinor: number;
}

export class PostgresDispatchRepository {
  constructor(private readonly pool: Pool) {}

  async findNearbyEligibleDrivers(input: {
    latitude: number;
    longitude: number;
    radiusMeters: number;
    limit?: number;
  }): Promise<NearbyDriver[]> {
    if (!Number.isFinite(input.latitude) || input.latitude < -90 || input.latitude > 90 ||
      !Number.isFinite(input.longitude) || input.longitude < -180 || input.longitude > 180) {
      throw new RangeError("Pickup coordinates are invalid.");
    }
    if (!Number.isSafeInteger(input.radiusMeters) || input.radiusMeters < 100 || input.radiusMeters > 50_000) {
      throw new RangeError("Dispatch radius must be between 100 and 50000 meters.");
    }
    const limit = input.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError("Dispatch result limit must be between 1 and 100.");
    }

    const result = await this.pool.query<{
      driver_id: string;
      latitude: string;
      longitude: string;
      distance_meters: string;
      wallet_balance_minor: string;
    }>(
      "SELECT p.driver_user_id::text AS driver_id, ST_Y(loc.location::geometry)::text AS latitude, ST_X(loc.location::geometry)::text AS longitude, ST_Distance(loc.location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography)::text AS distance_meters, wb.balance_minor::text AS wallet_balance_minor FROM driver_presence p JOIN driver_applications da ON da.user_id = p.driver_user_id AND da.status = 'approved' JOIN vehicles v ON v.id = p.vehicle_id AND v.driver_user_id = p.driver_user_id AND v.approval_status = 'approved' AND v.is_active = true JOIN driver_location_consents lc ON lc.driver_user_id = p.driver_user_id AND lc.granted_at IS NOT NULL AND lc.revoked_at IS NULL JOIN user_roles ur ON ur.user_id = p.driver_user_id AND ur.role = 'driver' JOIN driver_live_locations loc ON loc.driver_user_id = p.driver_user_id AND loc.expires_at > now() JOIN wallet_account_balances wb ON wb.owner_user_id = p.driver_user_id AND wb.account_kind = 'driver_available' WHERE p.status = 'online' AND wb.balance_minor > 0 AND ST_DWithin(loc.location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $3) ORDER BY ST_Distance(loc.location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography), p.driver_user_id LIMIT $4",
      [input.latitude, input.longitude, input.radiusMeters, limit],
    );

    return result.rows.map((row) => ({
      driverId: row.driver_id,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      distanceMeters: Number(row.distance_meters),
      walletBalanceMinor: Number(row.wallet_balance_minor),
    }));
  }
}