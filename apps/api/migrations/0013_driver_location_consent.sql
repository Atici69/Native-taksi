CREATE TABLE driver_location_consents (
  driver_user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  granted_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (granted_at IS NOT NULL AND revoked_at IS NULL)
    OR (granted_at IS NULL AND revoked_at IS NOT NULL)
  )
);

CREATE INDEX driver_presence_online_idx
  ON driver_presence (status, changed_at)
  WHERE status = 'online';

COMMENT ON TABLE driver_location_consents IS
  'Server-authoritative foreground live-location consent. Client booleans are never trusted.';
