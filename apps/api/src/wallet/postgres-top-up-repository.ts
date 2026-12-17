import type { Pool, PoolClient } from "pg";
import type {
  WalletTopUpCommand,
  WalletTopUpReceipt,
  WalletTopUpRepository,
  WalletTopUpTransaction,
} from "./top-up.js";

interface ExistingTopUpRow {
  journal_id: string;
  event_type: string;
  entry_count: number;
  dealer_debit_count: number;
  driver_credit_count: number;
  distinct_amount_count: number;
  dealer_id: string | null;
  driver_id: string | null;
  amount_minor: string | null;
  external_reference: string | null;
}

class PostgresWalletTopUpTransaction implements WalletTopUpTransaction {
  private dealerAccountId: string | null = null;
  private driverAccountId: string | null = null;

  constructor(private readonly client: PoolClient) {}

  async findTopUpByIdempotencyKey(key: string): Promise<WalletTopUpReceipt | null> {
    const result = await this.client.query<ExistingTopUpRow>(
      `SELECT j.id::text AS journal_id,
              j.event_type,
              count(e.id)::int AS entry_count,
              count(*) FILTER (
                WHERE e.direction = 'debit' AND a.account_kind = 'dealer_clearing'
              )::int AS dealer_debit_count,
              count(*) FILTER (
                WHERE e.direction = 'credit' AND a.account_kind = 'driver_available'
              )::int AS driver_credit_count,
              count(DISTINCT e.amount_minor)::int AS distinct_amount_count,
              max(a.owner_user_id::text) FILTER (WHERE a.account_kind = 'dealer_clearing') AS dealer_id,
              max(a.owner_user_id::text) FILTER (WHERE a.account_kind = 'driver_available') AS driver_id,
              max(e.amount_minor)::text AS amount_minor,
              max(j.external_reference) AS external_reference
         FROM wallet_journals j
         JOIN wallet_entries e ON e.journal_id = j.id
         JOIN wallet_accounts a ON a.id = e.account_id
        WHERE j.idempotency_key = $1
        GROUP BY j.id, j.event_type`,
      [key],
    );
    const row = result.rows[0];
    if (!row) return null;
    if (row.event_type !== "wallet.top_up" || row.entry_count !== 2 ||
      row.dealer_debit_count !== 1 || row.driver_credit_count !== 1 ||
      row.distinct_amount_count !== 1 || !row.dealer_id || !row.driver_id ||
      !row.amount_minor || !row.external_reference) {
      throw new Error("Idempotency key belongs to a non-top-up or invalid wallet journal.");
    }
    return {
      journalId: row.journal_id,
      dealerId: row.dealer_id,
      driverId: row.driver_id,
      amountMinor: Number(row.amount_minor),
      externalReference: row.external_reference,
    };
  }

  async hasActiveDealerAssignment(dealerId: string, driverId: string): Promise<boolean> {
    const result = await this.client.query(
      `SELECT 1
         FROM dealer_driver_assignments
        WHERE dealer_user_id = $1 AND driver_user_id = $2 AND is_active = true
        LIMIT 1`,
      [dealerId, driverId],
    );
    return result.rowCount === 1;
  }

  async isDriverAndVehicleApproved(driverId: string): Promise<boolean> {
    const result = await this.client.query(
      `SELECT 1
         FROM driver_applications da
        WHERE da.user_id = $1
          AND da.status = 'approved'
          AND EXISTS (
            SELECT 1 FROM vehicles v
             WHERE v.driver_user_id = da.user_id
               AND v.approval_status = 'approved'
               AND v.is_active = true
          )
        LIMIT 1`,
      [driverId],
    );
    return result.rowCount === 1;
  }

  async getDealerAvailableBalanceForUpdate(dealerId: string): Promise<number> {
    const account = await this.client.query<{ id: string }>(
      `SELECT id
         FROM wallet_accounts
        WHERE owner_user_id = $1
          AND account_kind = 'dealer_clearing'
          AND is_active = true
        FOR UPDATE`,
      [dealerId],
    );
    const row = account.rows[0];
    if (!row) throw new Error("Dealer wallet account is not configured or active.");
    this.dealerAccountId = row.id;

    const balance = await this.client.query<{ balance_minor: string }>(
      `SELECT COALESCE(sum(
                CASE direction WHEN 'credit' THEN amount_minor ELSE -amount_minor END
              ), 0)::text AS balance_minor
         FROM wallet_entries
        WHERE account_id = $1`,
      [row.id],
    );
    const amount = Number(balance.rows[0]?.balance_minor ?? "0");
    if (!Number.isSafeInteger(amount)) throw new RangeError("Dealer wallet balance exceeds safe integer range.");
    return amount;
  }

  async postBalancedTopUp(command: WalletTopUpCommand): Promise<WalletTopUpReceipt> {
    if (!this.dealerAccountId) {
      throw new Error("Dealer balance must be locked before posting a top-up.");
    }
    const driver = await this.client.query<{ id: string }>(
      `SELECT id
         FROM wallet_accounts
        WHERE owner_user_id = $1
          AND account_kind = 'driver_available'
          AND is_active = true
        FOR UPDATE`,
      [command.driverId],
    );
    const driverRow = driver.rows[0];
    if (!driverRow) throw new Error("Driver wallet account is not configured or active.");
    this.driverAccountId = driverRow.id;

    const journal = await this.client.query<{ id: string }>(
      `INSERT INTO wallet_journals
         (idempotency_key, event_type, external_reference, created_by)
       VALUES ($1, 'wallet.top_up', $2, $3)
       RETURNING id::text AS id`,
      [command.idempotencyKey, command.externalReference, command.dealerId],
    );
    const journalId = journal.rows[0]?.id;
    if (!journalId) throw new Error("Wallet journal could not be created.");

    await this.client.query(
      `INSERT INTO wallet_entries (journal_id, account_id, direction, amount_minor, currency)
       VALUES
         ($1, $2, 'debit', $3, 'TRY'),
         ($1, $4, 'credit', $3, 'TRY')`,
      [journalId, this.dealerAccountId, command.amountMinor, this.driverAccountId],
    );

    return {
      journalId,
      dealerId: command.dealerId,
      driverId: command.driverId,
      amountMinor: command.amountMinor,
      externalReference: command.externalReference,
    };
  }
}

export class PostgresWalletTopUpRepository implements WalletTopUpRepository {
  constructor(private readonly pool: Pool) {}

  async transaction<T>(work: (tx: WalletTopUpTransaction) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(new PostgresWalletTopUpTransaction(client));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
