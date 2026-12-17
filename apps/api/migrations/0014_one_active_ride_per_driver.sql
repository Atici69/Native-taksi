CREATE UNIQUE INDEX rides_one_active_per_driver_uidx
  ON rides (driver_user_id)
  WHERE driver_user_id IS NOT NULL
    AND status IN ('accepted', 'driver_arrived', 'in_progress');

COMMENT ON INDEX rides_one_active_per_driver_uidx IS
  'A driver may have at most one accepted or in-progress ride at a time.';
