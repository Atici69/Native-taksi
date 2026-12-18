-- Align driver onboarding with the commercial taxi operating requirements.
ALTER TYPE driver_document_type ADD VALUE IF NOT EXISTS 'ibb_working_license_qr';
ALTER TYPE driver_document_type ADD VALUE IF NOT EXISTS 'driver_card';
ALTER TYPE driver_document_type ADD VALUE IF NOT EXISTS 'criminal_record';
ALTER TYPE driver_document_type ADD VALUE IF NOT EXISTS 'src_certificate';
ALTER TYPE driver_document_type ADD VALUE IF NOT EXISTS 'psychotechnical_certificate';

ALTER TABLE driver_applications
  ADD COLUMN driver_card_number varchar(40)
    CHECK (driver_card_number IS NULL OR driver_card_number ~ '^[A-Z0-9-]{4,40}$');

CREATE UNIQUE INDEX driver_applications_driver_card_number_uidx
  ON driver_applications (driver_card_number)
  WHERE driver_card_number IS NOT NULL;

ALTER TABLE driver_document_upload_intents
  DROP CONSTRAINT driver_document_upload_intents_document_type_check;

ALTER TABLE driver_document_upload_intents
  ADD CONSTRAINT driver_document_upload_intents_document_type_check
  CHECK (document_type IN (
    'identity',
    'driving_license',
    'vehicle_registration',
    'commercial_taxi_authorization',
    'ibb_working_license_qr',
    'driver_card',
    'criminal_record',
    'src_certificate',
    'psychotechnical_certificate',
    'other'
  ));
