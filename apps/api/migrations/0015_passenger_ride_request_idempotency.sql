ALTER TABLE rides
  ADD COLUMN request_idempotency_key varchar(128);

CREATE UNIQUE INDEX rides_request_idempotency_uidx
  ON rides (request_idempotency_key)
  WHERE request_idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX rides_one_active_per_passenger_uidx
  ON rides (passenger_user_id)
  WHERE status IN ('requested', 'accepted', 'driver_arrived', 'in_progress');
