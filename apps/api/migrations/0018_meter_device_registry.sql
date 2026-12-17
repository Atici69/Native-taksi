CREATE TYPE meter_device_status AS ENUM ('pending', 'active', 'revoked');

CREATE TABLE meter_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  provider_code varchar(40) NOT NULL CHECK (provider_code ~ '^[a-z][a-z0-9_-]{1,39}$'),
  external_device_id varchar(128) NOT NULL,
  verification_key_reference varchar(200) NOT NULL,
  status meter_device_status NOT NULL DEFAULT 'pending',
  registered_by uuid NOT NULL REFERENCES app_users(id),
  approved_by uuid REFERENCES app_users(id),
  approved_at timestamptz,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_code, external_device_id),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK (
    (status = 'pending' AND approved_by IS NULL AND approved_at IS NULL)
    OR (status IN ('active', 'revoked') AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
  )
);

CREATE INDEX meter_devices_vehicle_status_idx
  ON meter_devices (vehicle_id, status, valid_from, valid_until);

CREATE TABLE meter_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES rides(id) ON DELETE RESTRICT,
  meter_device_id uuid NOT NULL REFERENCES meter_devices(id) ON DELETE RESTRICT,
  transaction_reference varchar(128) NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL CHECK (currency = 'TRY'),
  captured_at timestamptz NOT NULL,
  signed_payload_sha256 char(64) NOT NULL CHECK (signed_payload_sha256 ~ '^[a-f0-9]{64}$'),
  provider_id varchar(80) NOT NULL,
  verified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meter_device_id, transaction_reference),
  UNIQUE (ride_id)
);

CREATE INDEX meter_transactions_device_captured_idx
  ON meter_transactions (meter_device_id, captured_at DESC);
