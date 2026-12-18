ALTER TABLE wallet_accounts
  DROP CONSTRAINT wallet_account_owner_scope_check;

ALTER TABLE wallet_accounts
  ADD CONSTRAINT wallet_account_owner_scope_check
  CHECK (
    (account_kind IN ('passenger_available', 'driver_available', 'dealer_clearing') AND owner_user_id IS NOT NULL)
    OR
    (account_kind IN ('platform_clearing', 'platform_revenue') AND owner_user_id IS NULL)
  );
