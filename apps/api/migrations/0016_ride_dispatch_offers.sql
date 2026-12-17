CREATE TYPE ride_offer_status AS ENUM ('offered', 'accepted', 'declined', 'expired');

CREATE TABLE ride_dispatch_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES rides(id) ON DELETE RESTRICT,
  driver_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  status ride_offer_status NOT NULL DEFAULT 'offered',
  offered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  responded_at timestamptz,
  UNIQUE (ride_id, driver_user_id),
  CHECK (expires_at > offered_at),
  CHECK (
    (status = 'offered' AND responded_at IS NULL)
    OR (status <> 'offered' AND responded_at IS NOT NULL)
  )
);

CREATE INDEX ride_dispatch_offers_driver_idx
  ON ride_dispatch_offers (driver_user_id, status, expires_at);
CREATE INDEX ride_dispatch_offers_ride_idx
  ON ride_dispatch_offers (ride_id, status, offered_at);

COMMENT ON TABLE ride_dispatch_offers IS
  'First-accept wins taxi dispatch offers. No passenger/driver fare bidding is supported.';
