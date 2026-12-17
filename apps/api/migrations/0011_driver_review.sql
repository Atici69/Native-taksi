CREATE TYPE vehicle_review_status AS ENUM ('pending', 'approved', 'rejected');

ALTER TABLE vehicles
  ADD COLUMN approval_status vehicle_review_status NOT NULL DEFAULT 'pending',
  ADD COLUMN reviewed_by uuid REFERENCES app_users(id),
  ADD COLUMN reviewed_at timestamptz,
  ADD COLUMN review_note varchar(1000),
  ADD CONSTRAINT vehicles_active_requires_approval
    CHECK (is_active = false OR approval_status = 'approved');

CREATE INDEX vehicles_driver_approval_idx
  ON vehicles (driver_user_id, approval_status, is_active);

CREATE TABLE driver_review_actions (
  id bigserial PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES driver_applications(id) ON DELETE RESTRICT,
  reviewer_user_id uuid NOT NULL REFERENCES app_users(id),
  decision varchar(16) NOT NULL CHECK (decision IN ('approved', 'rejected')),
  note varchar(1000),
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX driver_review_actions_history_idx
  ON driver_review_actions (application_id, occurred_at DESC);
