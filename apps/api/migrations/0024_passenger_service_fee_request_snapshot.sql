-- Lock the passenger platform service fee at ride request time.
-- The fare is separate from the certified taximeter amount and remains stable
-- even if an administrator changes the global fee configuration mid-ride.

ALTER TABLE rides
  ADD COLUMN passenger_service_fee_enabled_snapshot boolean NOT NULL DEFAULT false,
  ADD COLUMN passenger_service_fee_config_version integer NOT NULL DEFAULT 1
    CHECK (passenger_service_fee_config_version > 0),
  ADD COLUMN passenger_service_fee_vat_rate_bps_snapshot integer NOT NULL DEFAULT 0
    CHECK (passenger_service_fee_vat_rate_bps_snapshot BETWEEN 0 AND 10000),
  ADD COLUMN passenger_service_fee_base_minor bigint NOT NULL DEFAULT 0
    CHECK (passenger_service_fee_base_minor >= 0),
  ADD COLUMN passenger_service_fee_vat_minor bigint NOT NULL DEFAULT 0
    CHECK (passenger_service_fee_vat_minor >= 0),
  ADD COLUMN passenger_service_fee_total_minor bigint NOT NULL DEFAULT 0
    CHECK (passenger_service_fee_total_minor >= 0),
  ADD COLUMN passenger_service_fee_currency char(3) NOT NULL DEFAULT 'TRY'
    CHECK (passenger_service_fee_currency = 'TRY'),
  ADD CONSTRAINT rides_passenger_service_fee_total_check
    CHECK (passenger_service_fee_total_minor = passenger_service_fee_base_minor + passenger_service_fee_vat_minor),
  ADD CONSTRAINT rides_passenger_service_fee_enabled_check
    CHECK (
      (passenger_service_fee_enabled_snapshot
        AND passenger_service_fee_base_minor > 0
        AND passenger_service_fee_vat_rate_bps_snapshot > 0)
      OR
      (NOT passenger_service_fee_enabled_snapshot
        AND passenger_service_fee_base_minor = 0
        AND passenger_service_fee_vat_rate_bps_snapshot = 0
        AND passenger_service_fee_vat_minor = 0
        AND passenger_service_fee_total_minor = 0)
    );

CREATE FUNCTION prevent_ride_passenger_service_fee_snapshot_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(
    NEW.passenger_service_fee_enabled_snapshot,
    NEW.passenger_service_fee_config_version,
    NEW.passenger_service_fee_vat_rate_bps_snapshot,
    NEW.passenger_service_fee_base_minor,
    NEW.passenger_service_fee_vat_minor,
    NEW.passenger_service_fee_total_minor,
    NEW.passenger_service_fee_currency
  ) IS DISTINCT FROM ROW(
    OLD.passenger_service_fee_enabled_snapshot,
    OLD.passenger_service_fee_config_version,
    OLD.passenger_service_fee_vat_rate_bps_snapshot,
    OLD.passenger_service_fee_base_minor,
    OLD.passenger_service_fee_vat_minor,
    OLD.passenger_service_fee_total_minor,
    OLD.passenger_service_fee_currency
  ) THEN
    RAISE EXCEPTION 'Passenger service fee quote is immutable after ride request creation'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER rides_passenger_service_fee_snapshot_immutable
BEFORE UPDATE ON rides
FOR EACH ROW EXECUTE FUNCTION prevent_ride_passenger_service_fee_snapshot_mutation();
