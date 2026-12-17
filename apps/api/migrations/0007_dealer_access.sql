ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'dealer';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'support';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'operations';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'finance';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'system_admin';

CREATE TABLE dealer_driver_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dealer_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  driver_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK (dealer_user_id <> driver_user_id),
  CHECK (
    (is_active = true AND revoked_at IS NULL)
    OR (is_active = false AND revoked_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX dealer_driver_active_assignment_uidx
  ON dealer_driver_assignments (dealer_user_id, driver_user_id)
  WHERE is_active = true;

CREATE INDEX dealer_driver_assignments_dealer_idx
  ON dealer_driver_assignments (dealer_user_id, is_active);
CREATE INDEX dealer_driver_assignments_driver_idx
  ON dealer_driver_assignments (driver_user_id, is_active);
