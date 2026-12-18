import type { Pool } from "pg";

export interface PassengerWalletLedgerEntry {
  entryId: string;
  journalId: string;
  eventType: string;
  externalReference: string | null;
  direction: "debit" | "credit";
  amountMinor: number;
  currency: "TRY";
  createdAt: Date;
}

export class PostgresPassengerWalletRepository {
  constructor(private readonly pool: Pool) {}

  async getBalance(passengerId: string): Promise<number> {
    if (!passengerId.trim()) throw new TypeError("Passenger identity is required.");
    const result = await this.pool.query<{ balance_minor: string }>(
      "SELECT COALESCE(max(balance_minor), 0)::text AS balance_minor FROM wallet_account_balances WHERE owner_user_id = $1 AND account_kind = 'passenger_available'",
      [passengerId],
    );
    const balance = Number(result.rows[0]?.balance_minor ?? "0");
    if (!Number.isSafeInteger(balance) || balance < 0) {
      throw new RangeError("Passenger wallet balance is invalid.");
    }
    return balance;
  }

  async getLedgerHistory(passengerId: string, limit = 20): Promise<PassengerWalletLedgerEntry[]> {
    if (!passengerId.trim() || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new TypeError("Passenger wallet history query is invalid.");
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
      "SELECT e.id::text AS entry_id, j.id::text AS journal_id, j.event_type, j.external_reference, e.direction::text AS direction, e.amount_minor::text, e.currency, e.created_at FROM wallet_accounts a JOIN wallet_entries e ON e.account_id = a.id JOIN wallet_journals j ON j.id = e.journal_id WHERE a.owner_user_id = $1 AND a.account_kind = 'passenger_available' ORDER BY e.created_at DESC, e.id DESC LIMIT $2",
      [passengerId, limit],
    );
    return result.rows.map((row) => {
      const amountMinor = Number(row.amount_minor);
      if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
        throw new RangeError("Passenger wallet ledger amount is invalid.");
      }
      return {
        entryId: row.entry_id,
        journalId: row.journal_id,
        eventType: row.event_type,
        externalReference: row.external_reference,
        direction: row.direction,
        amountMinor,
        currency: row.currency,
        createdAt: row.created_at,
      };
    });
  }
}
