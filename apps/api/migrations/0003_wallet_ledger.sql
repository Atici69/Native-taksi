-- Append-only double-entry wallet ledger. No service fee rule is encoded here.
CREATE TYPE wallet_account_kind AS ENUM (
  'driver_available',
  'dealer_clearing',
  'platform_clearing',
  'platform_revenue'
);
CREATE TYPE wallet_entry_direction AS ENUM ('debit', 'credit');

CREATE TABLE wallet_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid REFERENCES app_users(id),
  account_kind wallet_account_kind NOT NULL,
  account_code varchar(120) NOT NULL UNIQUE,
  currency char(3) NOT NULL DEFAULT 'TRY' CHECK (currency = 'TRY'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (account_kind = 'driver_available' AND owner_user_id IS NOT NULL)
    OR (account_kind <> 'driver_available')
  )
);

CREATE TABLE wallet_journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(128) NOT NULL UNIQUE,
  event_type varchar(80) NOT NULL CHECK (event_type ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  external_reference varchar(160),
  created_by uuid REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX wallet_journals_external_reference_uidx
  ON wallet_journals (external_reference)
  WHERE external_reference IS NOT NULL;

CREATE TABLE wallet_entries (
  id bigserial PRIMARY KEY,
  journal_id uuid NOT NULL REFERENCES wallet_journals(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  direction wallet_entry_direction NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL DEFAULT 'TRY' CHECK (currency = 'TRY'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wallet_entries_account_history_idx
  ON wallet_entries (account_id, created_at DESC, id DESC);
CREATE INDEX wallet_entries_journal_idx ON wallet_entries (journal_id);

CREATE FUNCTION assert_wallet_journal_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  entry_count bigint;
  debit_total numeric;
  credit_total numeric;
BEGIN
  SELECT count(*),
         COALESCE(sum(amount_minor) FILTER (WHERE direction = 'debit'), 0),
         COALESCE(sum(amount_minor) FILTER (WHERE direction = 'credit'), 0)
    INTO entry_count, debit_total, credit_total
    FROM wallet_entries
   WHERE journal_id = NEW.journal_id;

  IF entry_count < 2 OR debit_total <> credit_total THEN
    RAISE EXCEPTION 'Wallet journal % is not balanced', NEW.journal_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER wallet_journal_balanced
AFTER INSERT ON wallet_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION assert_wallet_journal_balanced();

CREATE FUNCTION prevent_wallet_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Wallet ledger records are append-only; post a reversal instead'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER wallet_journals_no_update_delete
BEFORE UPDATE OR DELETE ON wallet_journals
FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_mutation();

CREATE TRIGGER wallet_entries_no_update_delete
BEFORE UPDATE OR DELETE ON wallet_entries
FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_mutation();

CREATE VIEW wallet_account_balances AS
SELECT a.id AS account_id,
       a.owner_user_id,
       a.account_kind,
       a.account_code,
       a.currency,
       COALESCE(sum(
         CASE e.direction WHEN 'credit' THEN e.amount_minor ELSE -e.amount_minor END
       ), 0)::bigint AS balance_minor
  FROM wallet_accounts a
  LEFT JOIN wallet_entries e ON e.account_id = a.id
 GROUP BY a.id, a.owner_user_id, a.account_kind, a.account_code, a.currency;
