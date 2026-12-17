import type { Pool } from "pg";
import type { PassengerServiceFeeSettings } from "./passenger-service-fee.js";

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
}
