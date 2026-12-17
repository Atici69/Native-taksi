-- TAG Taksi core schema, PostgreSQL + PostGIS.
-- Apply only to a dedicated TAG Taksi database.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TYPE app_role AS ENUM ('passenger', 'driver');
CREATE TYPE driver_application_status AS ENUM ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended');
CREATE TYPE ride_status AS ENUM ('requested', 'accepted', 'driver_arrived', 'in_progress', 'completed', 'cancelled');

CREATE TABLE app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 varchar(16) NOT NULL UNIQUE,
  password_hash text NOT NULL,
  preferred_language varchar(5) NOT NULL DEFAULT 'tr'
    CHECK (preferred_language IN ('tr', 'en', 'ar')),
  is_active boolean NOT NULL DEFAULT true,
  phone_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role app_role NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE driver_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES app_users(id),
  status driver_application_status NOT NULL DEFAULT 'draft',
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES app_users(id),
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_user_id uuid NOT NULL REFERENCES app_users(id),
  plate_number varchar(16) NOT NULL UNIQUE,
  make varchar(80) NOT NULL,
  model varchar(80) NOT NULL,
  model_year smallint CHECK (model_year BETWEEN 1980 AND 2100),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passenger_user_id uuid NOT NULL REFERENCES app_users(id),
  driver_user_id uuid REFERENCES app_users(id),
  vehicle_id uuid REFERENCES vehicles(id),
  status ride_status NOT NULL DEFAULT 'requested',
  pickup_location geography(Point, 4326) NOT NULL,
  destination_location geography(Point, 4326),
  requested_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  arrived_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  estimated_fare_minor bigint CHECK (estimated_fare_minor IS NULL OR estimated_fare_minor > 0),
  estimated_fare_currency char(3) CHECK (estimated_fare_currency IS NULL OR estimated_fare_currency = 'TRY'),
  meter_device_id varchar(128),
  meter_transaction_reference varchar(128),
  meter_fare_minor bigint CHECK (meter_fare_minor IS NULL OR meter_fare_minor > 0),
  meter_fare_currency char(3) CHECK (meter_fare_currency IS NULL OR meter_fare_currency = 'TRY'),
  meter_captured_at timestamptz,
  meter_signature_verified boolean NOT NULL DEFAULT false,
  CHECK (
    status <> 'completed'
    OR (
      meter_device_id IS NOT NULL
      AND meter_transaction_reference IS NOT NULL
      AND meter_fare_minor IS NOT NULL
      AND meter_fare_currency = 'TRY'
      AND meter_captured_at IS NOT NULL
      AND meter_signature_verified = true
    )
  )
);

CREATE INDEX rides_requested_pickup_gix
  ON rides USING gist (pickup_location)
  WHERE status = 'requested';
CREATE INDEX rides_driver_status_idx ON rides (driver_user_id, status, requested_at DESC);
CREATE INDEX rides_passenger_history_idx ON rides (passenger_user_id, requested_at DESC);

CREATE TABLE audit_events (
  id bigserial PRIMARY KEY,
  actor_user_id uuid REFERENCES app_users(id),
  event_type varchar(100) NOT NULL,
  entity_type varchar(80) NOT NULL,
  entity_id uuid,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_entity_idx ON audit_events (entity_type, entity_id, occurred_at DESC);
