import type { Pool, PoolClient } from "pg";
import { calculateDriverServiceFee, type DriverServiceFeeSettings, type DriverServiceFeeSnapshot } from "./driver-service-fee.js";

interface SettingsRow {
  enabled: boolean;
  rate_bps: number;
  vat_rate_bps: number;
  version: number;
  updated_by: string | null;
  updated_at: Date;
  change_reason: string;
}

interface SnapshotRow {
  enabled: boolean;
  config_version: number;
  rate_bps: number;
  vat_rate_bps: number;
  meter_fare_minor: string;
  base_minor: string;
  vat_minor: string;
  total_minor: string;
  currency: "TRY";
  snapshot_at: Date;
}

function mapSettings(row: SettingsRow): DriverServiceFeeSettings & {
  updatedBy: string | null;
  updatedAt: Date;
  changeReason: string;
} {
  return {
    enabled: row.enabled,
    rateBps: row.rate_bps,
    vatRateBps: row.vat_rate_bps,
    version: row.version,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    changeReason: row.change_reason,
  };
}

function mapSnapshot(row: SnapshotRow): DriverServiceFeeSnapshot & { driverServiceFeeSnapshotAt: Date } {
  const meterFareMinor = Number(row.meter_fare_minor);
  const baseMinor = Number(row.base_minor);
  const vatMinor = Number(row.vat_minor);
  const totalMinor = Number(row.total_minor);
  if (![meterFareMinor, baseMinor, vatMinor, totalMinor].every(Number.isSafeInteger)) {
    throw new RangeError("Driver service fee snapshot exceeds the supported monetary range.");
  }
  return {
    enabled: row.enabled,
    configVersion: row.config_version,
    rateBps: row.rate_bps,
    vatRateBps: row.vat_rate_bps,
    meterFareMinor,
    baseMinor,
    vatMinor,
    totalMinor,
    currency: row.currency,
    driverServiceFeeSnapshotAt: row.snapshot_at,
  };
}

export class PostgresDriverServiceFeeRepository {
  constructor(private readonly pool: Pool) {}

  async getSettings(): Promise<DriverServiceFeeSettings & {
    updatedBy: string | null;
    updatedAt: Date;
    changeReason: string;
  }> {
    const result = await this.pool.query<SettingsRow>(
      "SELECT enabled, rate_bps, vat_rate_bps, version, updated_by::text, updated_at, change_reason FROM driver_service_fee_settings WHERE singleton_id = 1",
    );
    const row = result.rows[0];
    if (!row) throw new Error("Driver service fee settings are not initialized.");
    return mapSettings(row);
  }

  async updateSettings(input: {
    actorUserId: string;
    enabled: boolean;
    rateBps: number;
    vatRateBps: number;
    reason: string;
    now: Date;
  }): Promise<DriverServiceFeeSettings> {
    if (!input.actorUserId.trim() ||
      input.rateBps !== 1_000 ||
      !Number.isInteger(input.vatRateBps) || input.vatRateBps < 0 || input.vatRateBps > 10_000 ||
      !input.reason.trim() || input.reason.trim().length > 200 ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Driver service fee update is invalid; the contractual rate is fixed at 10%.");
    }
    if (input.enabled && (input.rateBps <= 0 || input.vatRateBps <= 0)) {
      throw new TypeError("Driver service fee rate and VAT must be configured before enabling collection.");
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query<SettingsRow>(
        "SELECT enabled, rate_bps, vat_rate_bps, version, updated_by::text, updated_at, change_reason FROM driver_service_fee_settings WHERE singleton_id = 1 FOR UPDATE",
      );
      if (!current.rows[0]) throw new Error("Driver service fee settings are not initialized.");
      const updated = await client.query<SettingsRow>(
        "UPDATE driver_service_fee_settings SET enabled = $1, rate_bps = $2, vat_rate_bps = $3, version = version + 1, updated_by = $4, updated_at = $5, change_reason = $6 WHERE singleton_id = 1 RETURNING enabled, rate_bps, vat_rate_bps, version, updated_by::text, updated_at, change_reason",
        [input.enabled, input.rateBps, input.vatRateBps, input.actorUserId, input.now, input.reason.trim()],
      );
      const row = updated.rows[0];
      if (!row) throw new Error("Driver service fee settings could not be updated.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, event_data, occurred_at) VALUES ($1, 'driver_service_fee.settings_updated', 'driver_service_fee_settings', jsonb_build_object('enabled', $2::boolean, 'rateBps', $3::integer, 'vatRateBps', $4::integer, 'version', $5::integer, 'reason', $6::text), $7)",
        [input.actorUserId, input.enabled, input.rateBps, input.vatRateBps, row.version, input.reason.trim(), input.now],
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

  async getSettingsForRideStart(client: PoolClient): Promise<DriverServiceFeeSettings> {
    const settingsResult = await client.query<SettingsRow>(
      "SELECT enabled, rate_bps, vat_rate_bps, version, updated_by::text, updated_at, change_reason FROM driver_service_fee_settings WHERE singleton_id = 1 FOR SHARE",
    );
    const settings = settingsResult.rows[0];
    if (!settings) throw new Error("Driver service fee settings are not initialized.");
    if (settings.enabled && (settings.rate_bps <= 0 || settings.vat_rate_bps <= 0)) {
      throw new Error("Driver service fee cannot be enabled without a configured rate and VAT.");
    }
    return mapSettings(settings);
  }

  async createCompletedRideFeeAndPostLedger(
    client: PoolClient,
    input: { rideId: string; driverId: string; meterFareMinor: number; now: Date },
  ): Promise<DriverServiceFeeSnapshot> {
    const rideResult = await client.query<{
      status: string;
      driver_user_id: string;
      driver_service_fee_enabled_snapshot: boolean;
      driver_service_fee_config_version: number;
      driver_service_fee_rate_bps_snapshot: number;
      driver_service_fee_vat_rate_bps_snapshot: number;
      meter_fare_minor: string;
      meter_fare_currency: "TRY";
    }>(
      "SELECT status::text, driver_user_id::text, driver_service_fee_enabled_snapshot, driver_service_fee_config_version, driver_service_fee_rate_bps_snapshot, driver_service_fee_vat_rate_bps_snapshot, meter_fare_minor::text, meter_fare_currency FROM rides WHERE id = $1 FOR SHARE",
      [input.rideId],
    );
    const ride = rideResult.rows[0];
    if (!ride || ride.status !== "completed" || ride.driver_user_id !== input.driverId ||
      Number(ride.meter_fare_minor) !== input.meterFareMinor || ride.meter_fare_currency !== "TRY") {
      throw new Error("Driver service fee settlement requires the assigned driver's verified completed meter fare.");
    }

    const snapshot = calculateDriverServiceFee({
      enabled: ride.driver_service_fee_enabled_snapshot,
      rateBps: ride.driver_service_fee_rate_bps_snapshot,
      vatRateBps: ride.driver_service_fee_vat_rate_bps_snapshot,
      version: ride.driver_service_fee_config_version,
    }, input.meterFareMinor);

    const inserted = await client.query<SnapshotRow>(
      "INSERT INTO ride_driver_service_fee_snapshots (ride_id, driver_user_id, enabled, config_version, rate_bps, vat_rate_bps, meter_fare_minor, base_minor, vat_minor, total_minor, currency, snapshot_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'TRY', $11) ON CONFLICT (ride_id) DO NOTHING RETURNING enabled, config_version, rate_bps, vat_rate_bps, meter_fare_minor::text, base_minor::text, vat_minor::text, total_minor::text, currency, snapshot_at",
      [input.rideId, input.driverId, snapshot.enabled, snapshot.configVersion, snapshot.rateBps, snapshot.vatRateBps, snapshot.meterFareMinor, snapshot.baseMinor, snapshot.vatMinor, snapshot.totalMinor, input.now],
    );
    let persisted: DriverServiceFeeSnapshot;
    if (inserted.rows[0]) {
      persisted = mapSnapshot(inserted.rows[0]);
    } else {
      const existing = await client.query<SnapshotRow>(
        "SELECT enabled, config_version, rate_bps, vat_rate_bps, meter_fare_minor::text, base_minor::text, vat_minor::text, total_minor::text, currency, snapshot_at FROM ride_driver_service_fee_snapshots WHERE ride_id = $1",
        [input.rideId],
      );
      const row = existing.rows[0];
      if (!row) throw new Error("Driver service fee snapshot could not be persisted.");
      persisted = mapSnapshot(row);
      if (persisted.enabled !== snapshot.enabled ||
        persisted.configVersion !== snapshot.configVersion ||
        persisted.rateBps !== snapshot.rateBps ||
        persisted.vatRateBps !== snapshot.vatRateBps ||
        persisted.meterFareMinor !== snapshot.meterFareMinor ||
        persisted.baseMinor !== snapshot.baseMinor ||
        persisted.vatMinor !== snapshot.vatMinor ||
        persisted.totalMinor !== snapshot.totalMinor) {
        throw new Error("Existing driver service fee snapshot does not match the immutable ride quote.");
      }
    }

    if (persisted.totalMinor > 0) {
      const driverAccount = await client.query<{ id: string }>(
        "SELECT id::text FROM wallet_accounts WHERE owner_user_id = $1 AND account_kind = 'driver_available' AND is_active = true FOR UPDATE",
        [input.driverId],
      );
      const driverAccountId = driverAccount.rows[0]?.id;
      if (!driverAccountId) throw new Error("Driver wallet account is not configured or active for service fee settlement.");

      await client.query(
        "INSERT INTO wallet_accounts (owner_user_id, account_kind, account_code, currency, is_active) VALUES (NULL, 'platform_revenue', 'platform:driver-service-fee-revenue:TRY', 'TRY', true) ON CONFLICT (account_code) DO NOTHING",
      );
      await client.query(
        "INSERT INTO wallet_accounts (owner_user_id, account_kind, account_code, currency, is_active) VALUES (NULL, 'platform_clearing', 'platform:driver-service-fee-vat-payable:TRY', 'TRY', true) ON CONFLICT (account_code) DO NOTHING",
      );
      const revenueAccount = await client.query<{ id: string }>(
        "SELECT id::text FROM wallet_accounts WHERE account_code = 'platform:driver-service-fee-revenue:TRY' AND account_kind = 'platform_revenue' AND is_active = true FOR UPDATE",
      );
      const vatAccount = await client.query<{ id: string }>(
        "SELECT id::text FROM wallet_accounts WHERE account_code = 'platform:driver-service-fee-vat-payable:TRY' AND account_kind = 'platform_clearing' AND is_active = true FOR UPDATE",
      );
      const revenueAccountId = revenueAccount.rows[0]?.id;
      const vatAccountId = vatAccount.rows[0]?.id;
      if (!revenueAccountId || !vatAccountId) throw new Error("Platform fee settlement accounts are unavailable.");

      const idempotencyKey = "driver-service-fee:" + input.rideId;
      const externalReference = "ride:" + input.rideId + ":driver-service-fee";
      const existingJournal = await client.query<{ id: string; event_type: string; external_reference: string | null }>(
        "SELECT id::text, event_type, external_reference FROM wallet_journals WHERE idempotency_key = $1",
        [idempotencyKey],
      );
      let journalId = existingJournal.rows[0]?.id;
      let createdEntries = false;
      if (existingJournal.rows[0]) {
        if (existingJournal.rows[0].event_type !== "wallet.driver_service_fee" ||
          existingJournal.rows[0].external_reference !== externalReference) {
          throw new Error("Driver service fee idempotency key belongs to another ledger event.");
        }
      } else {
        const journal = await client.query<{ id: string }>(
          "INSERT INTO wallet_journals (idempotency_key, event_type, external_reference, created_by) VALUES ($1, 'wallet.driver_service_fee', $2, $3) RETURNING id::text",
          [idempotencyKey, externalReference, input.driverId],
        );
        journalId = journal.rows[0]?.id;
      }
      if (!journalId) throw new Error("Driver service fee journal could not be created.");

      const entryCount = await client.query<{
        entry_count: string;
        debit_total: string;
        credit_total: string;
        driver_debit_count: string;
        revenue_credit_count: string;
        vat_credit_count: string;
        driver_debit_amount: string;
        revenue_credit_amount: string;
        vat_credit_amount: string;
      }>(
        "SELECT count(*)::text AS entry_count, COALESCE(sum(amount_minor) FILTER (WHERE direction = 'debit'), 0)::text AS debit_total, COALESCE(sum(amount_minor) FILTER (WHERE direction = 'credit'), 0)::text AS credit_total, count(*) FILTER (WHERE direction = 'debit' AND account_id = $2)::text AS driver_debit_count, count(*) FILTER (WHERE direction = 'credit' AND account_id = $3)::text AS revenue_credit_count, count(*) FILTER (WHERE direction = 'credit' AND account_id = $4)::text AS vat_credit_count, COALESCE(sum(amount_minor) FILTER (WHERE direction = 'debit' AND account_id = $2), 0)::text AS driver_debit_amount, COALESCE(sum(amount_minor) FILTER (WHERE direction = 'credit' AND account_id = $3), 0)::text AS revenue_credit_amount, COALESCE(sum(amount_minor) FILTER (WHERE direction = 'credit' AND account_id = $4), 0)::text AS vat_credit_amount FROM wallet_entries WHERE journal_id = $1",
        [journalId, driverAccountId, revenueAccountId, vatAccountId],
      );
      const entrySummary = entryCount.rows[0];
      if (!entrySummary) throw new Error("Driver service fee journal entries could not be inspected.");
      if (Number(entrySummary.entry_count) === 0) {
        await client.query(
          "INSERT INTO wallet_entries (journal_id, account_id, direction, amount_minor, currency) VALUES ($1, $2, 'debit', $3, 'TRY'), ($1, $4, 'credit', $5, 'TRY')",
          [journalId, driverAccountId, persisted.totalMinor, revenueAccountId, persisted.baseMinor],
        );
        if (persisted.vatMinor > 0) {
          await client.query(
            "INSERT INTO wallet_entries (journal_id, account_id, direction, amount_minor, currency) VALUES ($1, $2, 'credit', $3, 'TRY')",
            [journalId, vatAccountId, persisted.vatMinor],
          );
        }
        createdEntries = true;
      } else {
        const expectedEntries = persisted.vatMinor > 0 ? 3 : 2;
        if (Number(entrySummary.entry_count) !== expectedEntries ||
          Number(entrySummary.debit_total) !== persisted.totalMinor ||
          Number(entrySummary.credit_total) !== persisted.totalMinor ||
          Number(entrySummary.driver_debit_count) !== 1 ||
          Number(entrySummary.revenue_credit_count) !== 1 ||
          Number(entrySummary.vat_credit_count) !== (persisted.vatMinor > 0 ? 1 : 0) ||
          Number(entrySummary.driver_debit_amount) !== persisted.totalMinor ||
          Number(entrySummary.revenue_credit_amount) !== persisted.baseMinor ||
          Number(entrySummary.vat_credit_amount) !== persisted.vatMinor) {
          throw new Error("Existing driver service fee journal is not balanced with its immutable snapshot.");
        }
      }
      if (createdEntries) {
        await client.query(
          "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'wallet.driver_service_fee_posted', 'ride', $2, jsonb_build_object('baseMinor', $3::bigint, 'vatMinor', $4::bigint, 'totalMinor', $5::bigint, 'configVersion', $6::integer), $7)",
          [input.driverId, input.rideId, persisted.baseMinor, persisted.vatMinor, persisted.totalMinor, persisted.configVersion, input.now],
        );
      }
    }

    return persisted;
  }
}
