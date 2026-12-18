import type { Pool, PoolClient } from "pg";
import {
  calculatePassengerServiceFee,
  type PassengerServiceFeeSettings,
  type PassengerServiceFeeSnapshot,
} from "./passenger-service-fee.js";

interface PassengerServiceFeeSettingsRow {
  enabled: boolean;
  amount_minor: string;
  vat_rate_bps: number;
  version: number;
  updated_by: string | null;
  updated_at: Date;
  change_reason: string;
}

function mapSettings(row: PassengerServiceFeeSettingsRow): PassengerServiceFeeSettings {
  const amountMinor = Number(row.amount_minor);
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError("Passenger service fee amount is outside the supported monetary range.");
  }
  return {
    enabled: row.enabled,
    amountMinor,
    vatRateBps: row.vat_rate_bps,
    version: row.version,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    changeReason: row.change_reason,
  };
}

interface PassengerServiceFeeSnapshotRow {
  enabled: boolean;
  config_version: number;
  base_minor: string;
  vat_rate_bps: number;
  vat_minor: string;
  total_minor: string;
  currency: "TRY";
  snapshot_at: Date;
}

function mapSnapshot(row: PassengerServiceFeeSnapshotRow): PassengerServiceFeeSnapshot & { snapshotAt: Date } {
  const baseMinor = Number(row.base_minor);
  const vatMinor = Number(row.vat_minor);
  const totalMinor = Number(row.total_minor);
  if (![baseMinor, vatMinor, totalMinor].every(Number.isSafeInteger)) {
    throw new RangeError("Passenger service fee snapshot exceeds the supported monetary range.");
  }
  return {
    enabled: row.enabled,
    configVersion: row.config_version,
    baseMinor,
    vatRateBps: row.vat_rate_bps,
    vatMinor,
    totalMinor,
    currency: row.currency,
    snapshotAt: row.snapshot_at,
  };
}

export class PostgresPassengerServiceFeeRepository {
  constructor(private readonly pool: Pool) {}

  async getSettings(): Promise<PassengerServiceFeeSettings> {
    const result = await this.pool.query<PassengerServiceFeeSettingsRow>(
      "SELECT enabled, amount_minor::text, vat_rate_bps, version, updated_by::text, updated_at, change_reason FROM passenger_service_fee_settings WHERE singleton_id = 1",
    );
    const row = result.rows[0];
    if (!row) throw new Error("Passenger service fee settings are not initialized.");
    return mapSettings(row);
  }

  async updateSettings(input: {
    actorUserId: string;
    enabled: boolean;
    amountMinor: number;
    vatRateBps: number;
    reason: string;
    now: Date;
  }): Promise<PassengerServiceFeeSettings> {
    if (!input.actorUserId.trim() ||
        !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 ||
        !Number.isInteger(input.vatRateBps) || input.vatRateBps < 0 ||
        input.vatRateBps > 10_000 ||
        !input.reason.trim() || input.reason.trim().length > 200 ||
        !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Passenger service fee update is invalid.");
    }
    if (input.enabled && input.vatRateBps <= 0) {
      throw new TypeError("VAT rate must be configured before enabling the passenger service fee.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query<PassengerServiceFeeSettingsRow>(
        "SELECT enabled, amount_minor::text, vat_rate_bps, version, updated_by::text, updated_at, change_reason FROM passenger_service_fee_settings WHERE singleton_id = 1 FOR UPDATE",
      );
      if (!current.rows[0]) throw new Error("Passenger service fee settings are not initialized.");

      const updated = await client.query<PassengerServiceFeeSettingsRow>(
        "UPDATE passenger_service_fee_settings SET enabled = $1, amount_minor = $2, vat_rate_bps = $3, version = version + 1, updated_by = $4, updated_at = $5, change_reason = $6 WHERE singleton_id = 1 RETURNING enabled, amount_minor::text, vat_rate_bps, version, updated_by::text, updated_at, change_reason",
        [
          input.enabled,
          input.amountMinor,
          input.vatRateBps,
          input.actorUserId,
          input.now,
          input.reason.trim(),
        ],
      );
      const row = updated.rows[0];
      if (!row) throw new Error("Passenger service fee settings could not be updated.");

      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, event_data, occurred_at) VALUES ($1, 'passenger_service_fee.settings_updated', 'passenger_service_fee_settings', jsonb_build_object('enabled', $2::boolean, 'amountMinor', $3::bigint, 'vatRateBps', $4::integer, 'version', $5::integer, 'reason', $6::text), $7)",
        [
          input.actorUserId,
          input.enabled,
          input.amountMinor,
          input.vatRateBps,
          row.version,
          input.reason.trim(),
          input.now,
        ],
      );
      await client.query("COMMIT");
      return mapSettings(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async createCompletedRideSnapshot(
    client: PoolClient,
    rideId: string,
    now: Date,
  ): Promise<PassengerServiceFeeSnapshot & { snapshotAt: Date }> {
    if (!rideId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Passenger service fee snapshot command is invalid.");
    }

    // The quote was captured when the passenger requested the ride. Never
    // read the mutable global settings at completion time.
    const rideResult = await client.query<{
      status: string;
      requested_at: Date;
      enabled: boolean;
      config_version: number;
      base_minor: string;
      vat_rate_bps: number;
      vat_minor: string;
      total_minor: string;
      currency: "TRY";
    }>(
      "SELECT status::text, requested_at, passenger_service_fee_enabled_snapshot AS enabled, passenger_service_fee_config_version AS config_version, passenger_service_fee_base_minor::text AS base_minor, passenger_service_fee_vat_rate_bps_snapshot AS vat_rate_bps, passenger_service_fee_vat_minor::text AS vat_minor, passenger_service_fee_total_minor::text AS total_minor, passenger_service_fee_currency AS currency FROM rides WHERE id = $1 FOR SHARE",
      [rideId],
    );
    const ride = rideResult.rows[0];
    if (!ride || ride.status !== "completed") {
      throw new Error("Passenger service fee snapshot requires a completed ride.");
    }

    const snapshot = mapSnapshot({
      enabled: ride.enabled,
      config_version: ride.config_version,
      base_minor: ride.base_minor,
      vat_rate_bps: ride.vat_rate_bps,
      vat_minor: ride.vat_minor,
      total_minor: ride.total_minor,
      currency: ride.currency,
      snapshot_at: ride.requested_at,
    });

    const inserted = await client.query<PassengerServiceFeeSnapshotRow>(
      "INSERT INTO ride_passenger_service_fee_snapshots (ride_id, enabled, config_version, base_minor, vat_rate_bps, vat_minor, total_minor, currency, snapshot_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (ride_id) DO NOTHING RETURNING enabled, config_version, base_minor::text, vat_rate_bps, vat_minor::text, total_minor::text, currency, snapshot_at",
      [
        rideId,
        snapshot.enabled,
        snapshot.configVersion,
        snapshot.baseMinor,
        snapshot.vatRateBps,
        snapshot.vatMinor,
        snapshot.totalMinor,
        snapshot.currency,
        snapshot.snapshotAt,
      ],
    );
    if (inserted.rows[0]) return mapSnapshot(inserted.rows[0]);

    const existing = await client.query<PassengerServiceFeeSnapshotRow>(
      "SELECT enabled, config_version, base_minor::text, vat_rate_bps, vat_minor::text, total_minor::text, currency, snapshot_at FROM ride_passenger_service_fee_snapshots WHERE ride_id = $1",
      [rideId],
    );
    if (!existing.rows[0]) throw new Error("Passenger service fee snapshot could not be persisted.");
    return mapSnapshot(existing.rows[0]);
  }
}
