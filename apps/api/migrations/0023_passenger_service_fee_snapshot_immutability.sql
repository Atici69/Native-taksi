-- Passenger service fee snapshots are financial records and must be append-only.
-- Corrections must use a separate compensating/reversal record, never mutate history.

CREATE FUNCTION prevent_passenger_service_fee_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Passenger service fee snapshots are immutable; post a compensating record instead'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER passenger_service_fee_snapshots_no_update_delete
BEFORE UPDATE OR DELETE ON ride_passenger_service_fee_snapshots
FOR EACH ROW EXECUTE FUNCTION prevent_passenger_service_fee_snapshot_mutation();

CREATE TRIGGER passenger_service_fee_snapshots_no_truncate
BEFORE TRUNCATE ON ride_passenger_service_fee_snapshots
FOR EACH STATEMENT EXECUTE FUNCTION prevent_passenger_service_fee_snapshot_mutation();
