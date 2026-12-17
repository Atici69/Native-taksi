import type { Pool } from "pg";
import type { TariffSnapshot } from "./estimate.js";

export interface TariffDraftInput {
  regionCode: string;
  vehicleClass: string;
  versionLabel: string;
  sourceReference: string;
  effectiveFrom: Date;
  effectiveUntil?: Date;
  openingFareMinor: number;
  perKilometerMinor: number;
  perMinuteMinor: number;
  minimumFareMinor: number;
}

export class PostgresTariffRepository {
  constructor(private readonly pool: Pool) {}

  async getCurrentTariff(regionCode: string, vehicleClass: string, at: Date): Promise<TariffSnapshot | null> {
    if (!regionCode.trim() || !vehicleClass.trim() || !Number.isFinite(at.getTime())) {
      throw new TypeError("Tariff lookup is invalid.");
    }
    const result = await this.pool.query<{
      id: string;
      region_code: string;
      vehicle_class: string;
      effective_from: Date;
      effective_until: Date | null;
      opening_fare_minor: string;
      per_kilometer_minor: string;
      per_minute_minor: string;
      minimum_fare_minor: string;
      source_reference: string;
    }>(
      "SELECT id::text, region_code, vehicle_class, effective_from, effective_until, opening_fare_minor::text, per_kilometer_minor::text, per_minute_minor::text, minimum_fare_minor::text, source_reference FROM tariff_versions WHERE region_code = $1 AND vehicle_class = $2 AND status IN ('published', 'retired') AND effective_from <= $3 AND (effective_until IS NULL OR effective_until > $3) ORDER BY effective_from DESC LIMIT 1",
      [regionCode, vehicleClass, at],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      tariffId: row.id,
      regionCode: row.region_code,
      vehicleClass: row.vehicle_class,
      effectiveFrom: row.effective_from,
      ...(row.effective_until ? { effectiveUntil: row.effective_until } : {}),
      openingFareMinor: Number(row.opening_fare_minor),
      perKilometerMinor: Number(row.per_kilometer_minor),
      perMinuteMinor: Number(row.per_minute_minor),
      minimumFareMinor: Number(row.minimum_fare_minor),
      sourceReference: row.source_reference,
    };
  }

  async createDraft(input: TariffDraftInput, authenticatedActorId: string): Promise<string> {
    this.validateDraft(input);
    if (!authenticatedActorId.trim()) throw new TypeError("Authenticated actor is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{ id: string }>(
        "INSERT INTO tariff_versions (region_code, vehicle_class, version_label, source_reference, status, effective_from, effective_until, opening_fare_minor, per_kilometer_minor, per_minute_minor, minimum_fare_minor) VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9, $10) RETURNING id::text",
        [
          input.regionCode, input.vehicleClass, input.versionLabel, input.sourceReference,
          input.effectiveFrom, input.effectiveUntil ?? null, input.openingFareMinor,
          input.perKilometerMinor, input.perMinuteMinor, input.minimumFareMinor,
        ],
      );
      const id = result.rows[0]?.id;
      if (!id) throw new Error("Tariff draft could not be created.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data) VALUES ($1, 'tariff.draft_created', 'tariff', $2, jsonb_build_object('regionCode', $3::text, 'vehicleClass', $4::text))",
        [authenticatedActorId, id, input.regionCode, input.vehicleClass],
      );
      await client.query("COMMIT");
      return id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async approveDraft(tariffId: string, authenticatedReviewerId: string, now: Date): Promise<void> {
    if (!tariffId.trim() || !authenticatedReviewerId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Tariff approval command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const role = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [authenticatedReviewerId],
      );
      if (role.rowCount !== 1) throw new Error("Forbidden: tariff approval permission is required.");
      const updated = await client.query(
        "UPDATE tariff_versions SET status = 'approved', approved_by = $2, approved_at = $3 WHERE id = $1 AND status = 'draft'",
        [tariffId, authenticatedReviewerId, now],
      );
      if (updated.rowCount !== 1) throw new Error("Only a draft tariff can be approved.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'tariff.approved', 'tariff', $2, '{}'::jsonb, $3)",
        [authenticatedReviewerId, tariffId, now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async publishApproved(tariffId: string, authenticatedPublisherId: string, now: Date): Promise<void> {
    if (!tariffId.trim() || !authenticatedPublisherId.trim() || !Number.isFinite(now.getTime())) {
      throw new TypeError("Tariff publication command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const role = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [authenticatedPublisherId],
      );
      if (role.rowCount !== 1) throw new Error("Forbidden: tariff publication permission is required.");
      const tariffResult = await client.query<{
        region_code: string;
        vehicle_class: string;
        effective_from: Date;
        status: string;
      }>(
        "SELECT region_code, vehicle_class, effective_from, status::text FROM tariff_versions WHERE id = $1 FOR UPDATE",
        [tariffId],
      );
      const tariff = tariffResult.rows[0];
      if (!tariff || tariff.status !== "approved") throw new Error("Only an approved tariff can be published.");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [tariff.region_code + ":" + tariff.vehicle_class],
      );
      const previous = await client.query<{ id: string; effective_from: Date }>(
        "SELECT id::text, effective_from FROM tariff_versions WHERE region_code = $1 AND vehicle_class = $2 AND status = 'published' AND (effective_until IS NULL OR effective_until > $3) ORDER BY effective_from DESC FOR UPDATE",
        [tariff.region_code, tariff.vehicle_class, tariff.effective_from],
      );
      for (const row of previous.rows) {
        if (row.effective_from >= tariff.effective_from) {
          throw new Error("A published tariff already exists at or after this effective date.");
        }
        await client.query(
          "UPDATE tariff_versions SET status = 'retired', effective_until = $2 WHERE id = $1",
          [row.id, tariff.effective_from],
        );
      }
      await client.query(
        "UPDATE tariff_versions SET status = 'published', published_at = $2 WHERE id = $1 AND status = 'approved'",
        [tariffId, now],
      );
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'tariff.published', 'tariff', $2, jsonb_build_object('regionCode', $3::text, 'vehicleClass', $4::text), $5)",
        [authenticatedPublisherId, tariffId, tariff.region_code, tariff.vehicle_class, now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private validateDraft(input: TariffDraftInput): void {
    if (!input.regionCode.trim() || input.regionCode.length > 16 ||
      !input.vehicleClass.trim() || input.vehicleClass.length > 40 ||
      !input.versionLabel.trim() || input.versionLabel.length > 80 ||
      !/^https:\/\//i.test(input.sourceReference) || input.sourceReference.length > 500 ||
      !Number.isFinite(input.effectiveFrom.getTime()) ||
      (input.effectiveUntil && (!Number.isFinite(input.effectiveUntil.getTime()) || input.effectiveUntil <= input.effectiveFrom))) {
      throw new TypeError("Tariff draft metadata is invalid.");
    }
    for (const amount of [input.openingFareMinor, input.perKilometerMinor, input.perMinuteMinor, input.minimumFareMinor]) {
      if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new RangeError("Tariff amounts must be non-negative integer kuruş values.");
      }
    }
  }
}
