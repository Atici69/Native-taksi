-- Driver onboarding document metadata. Binary files remain in private object storage.
CREATE TYPE driver_document_type AS ENUM (
  'identity',
  'driving_license',
  'vehicle_registration',
  'commercial_taxi_authorization',
  'other'
);
CREATE TYPE driver_document_status AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE driver_application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES driver_applications(id) ON DELETE CASCADE,
  document_type driver_document_type NOT NULL,
  storage_object_key text NOT NULL UNIQUE,
  content_sha256 char(64) NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  status driver_document_status NOT NULL DEFAULT 'pending',
  reviewed_by uuid REFERENCES app_users(id),
  reviewed_at timestamptz,
  rejection_reason varchar(500),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'pending' AND reviewed_at IS NULL)
    OR (status <> 'pending' AND reviewed_at IS NOT NULL)
  )
);

CREATE INDEX driver_documents_application_idx
  ON driver_application_documents (application_id, uploaded_at DESC);

CREATE TABLE driver_application_events (
  id bigserial PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES driver_applications(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES app_users(id),
  previous_status driver_application_status,
  next_status driver_application_status NOT NULL,
  note varchar(1000),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX driver_application_events_history_idx
  ON driver_application_events (application_id, occurred_at DESC);
