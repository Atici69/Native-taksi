-- Passenger platform service fee configuration and immutable per-ride snapshots.
-- The feature is deliberately disabled by default; no payment collection is performed here.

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

INSERT INTO passenger_service_fee_settings (
  singleton_id, enabled, amount_minor, vat_rate_bps, version, updated_by, updated_at, change_reason
) VALUES (1, false, 2000, 0, 1, NULL, now(), 'initial_configuration')
ON CONFLICT (singleton_id) DO NOTHING;

CREATE TABLE ride_passenger_service_fee_snapshots (
  ride_id uuid PRIMARY KEY REFERENCES rides(id),
  enabled boolean NOT NULL,
  config_version integer NOT NULL CHECK (config_version > 0),
  base_minor bigint NOT NULL CHECK (base_minor >= 0),
  vat_rate_bps integer NOT NULL CHECK (vat_rate_bps BETWEEN 0 AND 10000),
  vat_minor bigint NOT NULL CHECK (vat_minor >= 0),
  total_minor bigint NOT NULL CHECK (total_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'TRY' CHECK (currency = 'TRY'),
  snapshot_at timestamptz NOT NULL,
  CHECK (total_minor = base_minor + vat_minor),
  CHECK (enabled OR (base_minor = 0 AND vat_minor = 0 AND total_minor = 0))
);

CREATE INDEX ride_passenger_service_fee_snapshots_created_idx
  ON ride_passenger_service_fee_snapshots (snapshot_at DESC);
