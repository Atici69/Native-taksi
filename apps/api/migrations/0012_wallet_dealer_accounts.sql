ALTER TABLE wallet_accounts
  ADD CONSTRAINT wallet_account_owner_scope_check
  CHECK (
    (account_kind IN ('driver_available', 'dealer_clearing') AND owner_user_id IS NOT NULL)
    OR
    (account_kind IN ('platform_clearing', 'platform_revenue') AND owner_user_id IS NULL)
  );

CREATE UNIQUE INDEX wallet_accounts_owner_kind_uidx
  ON wallet_accounts (owner_user_id, account_kind)
  WHERE owner_user_id IS NOT NULL;
