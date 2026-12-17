-- Ensure the platform role enum can represent privileged operators.
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'dealer';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'support';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'operations';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'finance';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'system_admin';

-- Independent, default-disabled passenger service fee configuration and immutable ride snapshot.
CREATE TABLE passenger_service_fee_settings (
  singleton_id smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  enabled boolean NOT NULL DEFAULT false,
  amount_minor bigint NOT NULL DEFAULT 2000 CHECK (amount_minor > 0),
  vat_rate_bps integer NOT NULL DEFAULT 0 CHECK (vat_rate_bps BETWEEN 0 AND 10000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by uuid REFERENCES app_users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  change_reason varchar(200) NOT NULL DEFAULT 'initial_configuration',
  CHECK (NOT enabled OR vat_rate_bps > 0)
);

INSERT INTO passenger_service_fee_settings (singleton_id, enabled, amount_minor, vat_rate_bps)
VALUES (1, false, 2000, 0)
ON CONFLICT (singleton_id) DO NOTHING;

ALTER TABLE rides
  ADD COLUMN passenger_service_fee_enabled_snapshot boolean NOT NULL DEFAULT false,
  ADD COLUMN passenger_service_fee_config_version integer,
  ADD COLUMN passenger_service_fee_base_minor bigint NOT NULL DEFAULT 0 CHECK (passenger_service_fee_base_minor >= 0),
  ADD COLUMN passenger_service_fee_vat_minor bigint NOT NULL DEFAULT 0 CHECK (passenger_service_fee_vat_minor >= 0),
  ADD COLUMN passenger_service_fee_total_minor bigint NOT NULL DEFAULT 0 CHECK (passenger_service_fee_total_minor >= 0),
  ADD COLUMN passenger_service_fee_currency char(3) NOT NULL DEFAULT 'TRY' CHECK (passenger_service_fee_currency = 'TRY');

ALTER TABLE rides
  ADD CONSTRAINT rides_passenger_service_fee_snapshot_consistent
  CHECK (
    (passenger_service_fee_enabled_snapshot = false
      AND passenger_service_fee_base_minor = 0
      AND passenger_service_fee_vat_minor = 0
      AND passenger_service_fee_total_minor = 0)
    OR
    (passenger_service_fee_enabled_snapshot = true
      AND passenger_service_fee_config_version IS NOT NULL
      AND passenger_service_fee_base_minor > 0
      AND passenger_service_fee_total_minor =
        passenger_service_fee_base_minor + passenger_service_fee_vat_minor)
  );

CREATE FUNCTION prevent_passenger_service_fee_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.passenger_service_fee_config_version IS NOT NULL AND (
    NEW.passenger_service_fee_enabled_snapshot IS DISTINCT FROM OLD.passenger_service_fee_enabled_snapshot OR
    NEW.passenger_service_fee_config_version IS DISTINCT FROM OLD.passenger_service_fee_config_version OR
    NEW.passenger_service_fee_base_minor IS DISTINCT FROM OLD.passenger_service_fee_base_minor OR
    NEW.passenger_service_fee_vat_minor IS DISTINCT FROM OLD.passenger_service_fee_vat_minor OR
    NEW.passenger_service_fee_total_minor IS DISTINCT FROM OLD.passenger_service_fee_total_minor OR
    NEW.passenger_service_fee_currency IS DISTINCT FROM OLD.passenger_service_fee_currency
  ) THEN
    RAISE EXCEPTION 'Passenger service fee ride snapshots are immutable'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rides_passenger_service_fee_snapshot_immutable
BEFORE UPDATE OF
  passenger_service_fee_enabled_snapshot,
  passenger_service_fee_config_version,
  passenger_service_fee_base_minor,
  passenger_service_fee_vat_minor,
  passenger_service_fee_total_minor,
  passenger_service_fee_currency
ON rides
FOR EACH ROW EXECUTE FUNCTION prevent_passenger_service_fee_snapshot_mutation();
