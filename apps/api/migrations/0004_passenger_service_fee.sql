-- Ensure the platform role enum can represent privileged operators.
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'dealer';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'support';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'operations';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'finance';
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'system_admin';

-- Passenger service fee settings and immutable ride snapshots are created only
-- by migration 0002_passenger_service_fee.sql. Keep this migration focused on
-- the role values it introduces; duplicating the fee schema here would make
-- a clean migration run fail with "relation already exists".
