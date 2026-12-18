-- Driver service fee: 10% of the verified meter fare plus configured VAT.
-- The rate/VAT configuration is snapshotted at ride start and settled atomically
-- with verified meter completion through the append-only double-entry ledger.

CREATE TABLE driver_service_fee_settings (
  singleton_id smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  enabled boolean NOT NULL DEFAULT false,
  rate_bps integer NOT NULL DEFAULT 1000 CHECK (rate_bps BETWEEN 0 AND 10000),
  vat_rate_bps integer NOT NULL DEFAULT 0 CHECK (vat_rate_bps BETWEEN 0 AND 10000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by uuid REFERENCES app_users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  change_reason varchar(200) NOT NULL DEFAULT 'initial_configuration',
  CHECK (NOT enabled OR (rate_bps > 0 AND vat_rate_bps > 0))
);

INSERT INTO driver_service_fee_settings (
  singleton_id, enabled, rate_bps, vat_rate_bps, version, change_reason
) VALUES (1, false, 1000, 0, 1, 'initial_configuration')
ON CONFLICT (singleton_id) DO NOTHING;

ALTER TABLE rides
  ADD COLUMN driver_service_fee_enabled_snapshot boolean NOT NULL DEFAULT false,
  ADD COLUMN driver_service_fee_config_version integer NOT NULL DEFAULT 1
    CHECK (driver_service_fee_config_version > 0),
  ADD COLUMN driver_service_fee_rate_bps_snapshot integer NOT NULL DEFAULT 1000
    CHECK (driver_service_fee_rate_bps_snapshot BETWEEN 0 AND 10000),
  ADD COLUMN driver_service_fee_vat_rate_bps_snapshot integer NOT NULL DEFAULT 0
    CHECK (driver_service_fee_vat_rate_bps_snapshot BETWEEN 0 AND 10000),
  ADD COLUMN driver_service_fee_currency char(3) NOT NULL DEFAULT 'TRY'
    CHECK (driver_service_fee_currency = 'TRY'),
  ADD CONSTRAINT rides_driver_service_fee_enabled_check
    CHECK (
      NOT driver_service_fee_enabled_snapshot
      OR (driver_service_fee_rate_bps_snapshot > 0 AND driver_service_fee_vat_rate_bps_snapshot > 0)
    );

CREATE FUNCTION prevent_ride_driver_service_fee_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.driver_service_fee_enabled_snapshot,
    NEW.driver_service_fee_config_version,
    NEW.driver_service_fee_rate_bps_snapshot,
    NEW.driver_service_fee_vat_rate_bps_snapshot,
    NEW.driver_service_fee_currency
  ) IS DISTINCT FROM ROW(
    OLD.driver_service_fee_enabled_snapshot,
    OLD.driver_service_fee_config_version,
    OLD.driver_service_fee_rate_bps_snapshot,
    OLD.driver_service_fee_vat_rate_bps_snapshot,
    OLD.driver_service_fee_currency
  ) AND NOT (OLD.status = 'driver_arrived' AND NEW.status = 'in_progress') THEN
    RAISE EXCEPTION 'Driver service fee configuration is immutable after ride start'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rides_driver_service_fee_snapshot_immutable
BEFORE UPDATE ON rides
FOR EACH ROW EXECUTE FUNCTION prevent_ride_driver_service_fee_snapshot_mutation();

CREATE TABLE ride_driver_service_fee_snapshots (
  ride_id uuid PRIMARY KEY REFERENCES rides(id) ON DELETE RESTRICT,
  driver_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  enabled boolean NOT NULL,
  config_version integer NOT NULL CHECK (config_version > 0),
  rate_bps integer NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  vat_rate_bps integer NOT NULL CHECK (vat_rate_bps BETWEEN 0 AND 10000),
  meter_fare_minor bigint NOT NULL CHECK (meter_fare_minor > 0),
  base_minor bigint NOT NULL CHECK (base_minor >= 0),
  vat_minor bigint NOT NULL CHECK (vat_minor >= 0),
  total_minor bigint NOT NULL CHECK (total_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'TRY' CHECK (currency = 'TRY'),
  snapshot_at timestamptz NOT NULL,
  CHECK (total_minor = base_minor + vat_minor),
  CHECK (
    (enabled AND rate_bps > 0 AND vat_rate_bps > 0)
    OR (NOT enabled AND base_minor = 0 AND vat_minor = 0 AND total_minor = 0)
  )
);

CREATE INDEX ride_driver_service_fee_snapshots_driver_idx
  ON ride_driver_service_fee_snapshots (driver_user_id, snapshot_at DESC);

CREATE FUNCTION prevent_driver_service_fee_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Driver service fee snapshots are immutable; post a compensating record instead'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER driver_service_fee_snapshots_no_update_delete
BEFORE UPDATE OR DELETE ON ride_driver_service_fee_snapshots
FOR EACH ROW EXECUTE FUNCTION prevent_driver_service_fee_snapshot_mutation();

CREATE TRIGGER driver_service_fee_snapshots_no_truncate
BEFORE TRUNCATE ON ride_driver_service_fee_snapshots
FOR EACH STATEMENT EXECUTE FUNCTION prevent_driver_service_fee_snapshot_mutation();
