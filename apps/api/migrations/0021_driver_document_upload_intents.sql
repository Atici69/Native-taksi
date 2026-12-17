CREATE TYPE document_upload_intent_status AS ENUM ('issued', 'finalized', 'expired');

CREATE TABLE driver_document_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES driver_applications(id) ON DELETE RESTRICT,
  owner_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  document_type varchar(40) NOT NULL CHECK (document_type IN ('identity', 'driving_license', 'vehicle_registration', 'commercial_taxi_authorization', 'other')),
  object_key varchar(500) NOT NULL UNIQUE,
  expected_content_type varchar(80) NOT NULL CHECK (expected_content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  maximum_size_bytes integer NOT NULL CHECK (maximum_size_bytes BETWEEN 1 AND 10485760),
  expires_at timestamptz NOT NULL,
  status document_upload_intent_status NOT NULL DEFAULT 'issued',
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'finalized' AND finalized_at IS NOT NULL) OR (status <> 'finalized' AND finalized_at IS NULL))
);

CREATE INDEX driver_document_upload_intents_owner_idx
  ON driver_document_upload_intents (owner_user_id, status, expires_at);
