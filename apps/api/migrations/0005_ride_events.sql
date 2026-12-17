ALTER TABLE rides
  ADD COLUMN version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  ADD COLUMN dispatch_expires_at timestamptz,
  ADD COLUMN cancellation_reason varchar(500);

CREATE TABLE ride_events (
  id bigserial PRIMARY KEY,
  ride_id uuid NOT NULL REFERENCES rides(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES app_users(id),
  previous_status ride_status,
  next_status ride_status NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ride_id, idempotency_key)
);

CREATE INDEX ride_events_history_idx
  ON ride_events (ride_id, occurred_at DESC, id DESC);

CREATE FUNCTION prevent_ride_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Ride events are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER ride_events_no_update_delete
BEFORE UPDATE OR DELETE ON ride_events
FOR EACH ROW EXECUTE FUNCTION prevent_ride_event_mutation();
