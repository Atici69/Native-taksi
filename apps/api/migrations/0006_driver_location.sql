CREATE TYPE driver_presence_status AS ENUM ('offline', 'online');

CREATE TABLE driver_presence (
  driver_user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  vehicle_id uuid REFERENCES vehicles(id),
  status driver_presence_status NOT NULL DEFAULT 'offline',
  changed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'online' OR vehicle_id IS NOT NULL)
);

CREATE TABLE driver_live_locations (
  driver_user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  location geography(Point, 4326) NOT NULL,
  accuracy_meters numeric(8,2) NOT NULL CHECK (accuracy_meters BETWEEN 0 AND 1000),
  recorded_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > recorded_at)
);

CREATE INDEX driver_live_locations_gix
  ON driver_live_locations USING gist (location);
CREATE INDEX driver_live_locations_expiry_idx
  ON driver_live_locations (expires_at);
