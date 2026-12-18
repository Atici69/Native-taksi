import type { Pool } from "pg";
import type { PlatformRole } from "../access/authorization.js";

export interface ProvisionedWalletAccount {
  accountId: string;
  accountKind: "passenger_available" | "driver_available" | "dealer_clearing";
  currency: "TRY";
}

export class PostgresWalletAccountProvisioningRepository {
  constructor(private readonly pool: Pool) {}

  async ensureOwnWalletAccounts(authenticatedUserId: string): Promise<ProvisionedWalletAccount[]> {
    if (!authenticatedUserId.trim()) throw new TypeError("Authenticated user identity is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const roleResult = await client.query<{ role: PlatformRole }>(
        "SELECT ur.role::text AS role FROM user_roles ur WHERE ur.user_id = $1 AND (ur.role = 'passenger' OR ur.role = 'dealer' OR (ur.role = 'driver' AND EXISTS (SELECT 1 FROM driver_applications da WHERE da.user_id = ur.user_id AND da.status = 'approved'))) ORDER BY ur.role",
        [authenticatedUserId],
      );
      const roles = new Set(roleResult.rows.map((row) => row.role));
      const accountKinds: Array<"passenger_available" | "driver_available" | "dealer_clearing"> = [];
      if (roles.has("passenger")) accountKinds.push("passenger_available");
      if (roles.has("driver")) accountKinds.push("driver_available");
      if (roles.has("dealer")) accountKinds.push("dealer_clearing");
      if (accountKinds.length === 0) {
        throw new Error("Only a passenger, approved driver or dealer account can have an operational wallet.");
      }

      const accounts: ProvisionedWalletAccount[] = [];
      for (const kind of accountKinds) {
        const prefix = kind === "passenger_available" ? "passenger" : kind === "driver_available" ? "driver" : "dealer";
        const result = await client.query<{ id: string; account_kind: "passenger_available" | "driver_available" | "dealer_clearing" }>(
          "INSERT INTO wallet_accounts (owner_user_id, account_kind, account_code, currency, is_active) VALUES ($1, $2, $3, 'TRY', true) ON CONFLICT DO NOTHING RETURNING id::text, account_kind::text",
          [authenticatedUserId, kind, `${prefix}:${authenticatedUserId}`],
        );
        let row = result.rows[0];
        if (!row) {
          const existing = await client.query<{ id: string; account_kind: "passenger_available" | "driver_available" | "dealer_clearing"; is_active: boolean }>(
            "SELECT id::text, account_kind::text, is_active FROM wallet_accounts WHERE owner_user_id = $1 AND account_kind = $2",
            [authenticatedUserId, kind],
          );
          row = existing.rows[0];
        }
        if (!row || row.account_kind !== kind) throw new Error("Wallet account could not be provisioned.");
        if ("is_active" in row && row.is_active === false) throw new Error("Wallet account is inactive and requires operations review.");
        accounts.push({ accountId: row.id, accountKind: row.account_kind, currency: "TRY" });
      }
      await client.query("COMMIT");
      return accounts;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
