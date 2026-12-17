import type { Pool } from "pg";

export interface DealerDriverSummary {
  driverId: string;
  phoneE164: string;
  preferredLanguage: "tr" | "en" | "ar";
  vehiclePlate: string | null;
  walletBalanceMinor: number;
  currency: "TRY";
}

export interface WalletLedgerEntry {
  entryId: string;
  journalId: string;
  eventType: string;
  externalReference: string | null;
  direction: "debit" | "credit";
  amountMinor: number;
  currency: "TRY";
  createdAt: Date;
}

export class PostgresDealerWalletRepository {
  constructor(private readonly pool: Pool) {}

  async assignDriver(input: {
    dealerId: string;
    driverId: string;
    authenticatedOperationsId: string;
    now: Date;
  }): Promise<{ assignmentId: string; replayed: boolean }> {
    if (!input.dealerId.trim() || !input.driverId.trim() ||
      !input.authenticatedOperationsId.trim() || !Number.isFinite(input.now.getTime()) ||
      input.dealerId === input.driverId) {
      throw new TypeError("Dealer assignment command is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const operations = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedOperationsId],
      );
      if (operations.rowCount !== 1) throw new Error("Forbidden: operations role is required.");
      const parties = await client.query(
        "SELECT 1 WHERE EXISTS (SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'dealer') AND EXISTS (SELECT 1 FROM user_roles ur JOIN driver_applications da ON da.user_id = ur.user_id WHERE ur.user_id = $2 AND ur.role = 'driver' AND da.status = 'approved')",
        [input.dealerId, input.driverId],
      );
      if (parties.rowCount !== 1) throw new Error("Dealer and approved driver roles are required.");

      const existing = await client.query<{ id: string }>(
        "SELECT id::text FROM dealer_driver_assignments WHERE dealer_user_id = $1 AND driver_user_id = $2 AND is_active = true FOR UPDATE",
        [input.dealerId, input.driverId],
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return { assignmentId: existing.rows[0].id, replayed: true };
      }
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO dealer_driver_assignments (dealer_user_id, driver_user_id, is_active, assigned_at) VALUES ($1, $2, true, $3) RETURNING id::text",
        [input.dealerId, input.driverId, input.now],
      );
      const assignmentId = inserted.rows[0]?.id;
      if (!assignmentId) throw new Error("Dealer assignment could not be created.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'dealer.driver_assigned', 'dealer_driver_assignment', $2, jsonb_build_object('dealerId', $3::text, 'driverId', $4::text), $5)",
        [input.authenticatedOperationsId, assignmentId, input.dealerId, input.driverId, input.now],
      );
      await client.query("COMMIT");
      return { assignmentId, replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async revokeAssignment(input: {
    assignmentId: string;
    authenticatedOperationsId: string;
    now: Date;
  }): Promise<void> {
    if (!input.assignmentId.trim() || !input.authenticatedOperationsId.trim() ||
      !Number.isFinite(input.now.getTime())) {
      throw new TypeError("Dealer assignment revocation is invalid.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const operations = await client.query(
        "SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('operations', 'system_admin') LIMIT 1",
        [input.authenticatedOperationsId],
      );
      if (operations.rowCount !== 1) throw new Error("Forbidden: operations role is required.");
      const result = await client.query(
        "UPDATE dealer_driver_assignments SET is_active = false, revoked_at = $2 WHERE id = $1 AND is_active = true",
        [input.assignmentId, input.now],
      );
      if (result.rowCount !== 1) throw new Error("Active dealer assignment was not found.");
      await client.query(
        "INSERT INTO audit_events (actor_user_id, event_type, entity_type, entity_id, event_data, occurred_at) VALUES ($1, 'dealer.driver_assignment_revoked', 'dealer_driver_assignment', $2, '{}'::jsonb, $3)",
        [input.authenticatedOperationsId, input.assignmentId, input.now],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listAssignedDrivers(dealerId: string): Promise<DealerDriverSummary[]> {
    if (!dealerId.trim()) throw new TypeError("Dealer identity is required.");
    const result = await this.pool.query<{
      driver_id: string;
      phone_e164: string;
      preferred_language: "tr" | "en" | "ar";
      plate_number: string | null;
      balance_minor: string;
    }>(
      "SELECT u.id::text AS driver_id, u.phone_e164, u.preferred_language, v.plate_number, COALESCE(wb.balance_minor, 0)::text AS balance_minor FROM dealer_driver_assignments a JOIN user_roles ur ON ur.user_id = a.driver_user_id AND ur.role = 'driver' JOIN driver_applications da ON da.user_id = a.driver_user_id AND da.status = 'approved' JOIN app_users u ON u.id = a.driver_user_id LEFT JOIN vehicles v ON v.driver_user_id = u.id AND v.is_active = true AND v.approval_status = 'approved' LEFT JOIN wallet_account_balances wb ON wb.owner_user_id = u.id AND wb.account_kind = 'driver_available' WHERE a.dealer_user_id = $1 AND a.is_active = true ORDER BY u.created_at DESC",
      [dealerId],
    );
    return result.rows.map((row) => ({
      driverId: row.driver_id,
      phoneE164: row.phone_e164,
      preferredLanguage: row.preferred_language,
      vehiclePlate: row.plate_number,
      walletBalanceMinor: Number(row.balance_minor),
      currency: "TRY",
    }));
  }

  async getWalletBalance(ownerUserId: string, accountKind: "driver_available" | "dealer_clearing"): Promise<number> {
    if (!ownerUserId.trim()) throw new TypeError("Wallet owner is required.");
    const result = await this.pool.query<{ balance_minor: string }>(
      "SELECT COALESCE(max(balance_minor), 0)::text AS balance_minor FROM wallet_account_balances WHERE owner_user_id = $1 AND account_kind = $2",
      [ownerUserId, accountKind],
    );
    const balance = Number(result.rows[0]?.balance_minor ?? "0");
    if (!Number.isSafeInteger(balance)) throw new RangeError("Wallet balance exceeds safe integer range.");
    return balance;
  }

  async getLedgerHistory(input: {
    ownerUserId: string;
    accountKind: "driver_available" | "dealer_clearing";
    limit?: number;
  }): Promise<WalletLedgerEntry[]> {
    const limit = input.limit ?? 50;
    if (!input.ownerUserId.trim() || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("Wallet history query is invalid.");
    }
    const result = await this.pool.query<{
      entry_id: string;
      journal_id: string;
      event_type: string;
      external_reference: string | null;
      direction: "debit" | "credit";
      amount_minor: string;
      currency: "TRY";
      created_at: Date;
    }>(
      "SELECT e.id::text AS entry_id, j.id::text AS journal_id, j.event_type, j.external_reference, e.direction::text AS direction, e.amount_minor::text, e.currency, e.created_at FROM wallet_accounts a JOIN wallet_entries e ON e.account_id = a.id JOIN wallet_journals j ON j.id = e.journal_id WHERE a.owner_user_id = $1 AND a.account_kind = $2 ORDER BY e.created_at DESC, e.id DESC LIMIT $3",
      [input.ownerUserId, input.accountKind, limit],
    );
    return result.rows.map((row) => ({
      entryId: row.entry_id,
      journalId: row.journal_id,
      eventType: row.event_type,
      externalReference: row.external_reference,
      direction: row.direction,
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      createdAt: row.created_at,
    }));
  }

  async canDealerAccessDriver(dealerId: string, driverId: string): Promise<boolean> {
    const result = await this.pool.query(
      "SELECT 1 FROM dealer_driver_assignments WHERE dealer_user_id = $1 AND driver_user_id = $2 AND is_active = true LIMIT 1",
      [dealerId, driverId],
    );
    return result.rowCount === 1;
  }
}
