CREATE UNIQUE INDEX vehicles_one_active_per_driver_uidx
  ON vehicles (driver_user_id)
  WHERE is_active = true;
