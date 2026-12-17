CREATE TYPE tariff_publication_status AS ENUM ('draft', 'approved', 'published', 'retired');

CREATE TABLE tariff_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  region_code varchar(16) NOT NULL,
  vehicle_class varchar(40) NOT NULL,
  version_label varchar(80) NOT NULL,
  source_reference varchar(500) NOT NULL,
  status tariff_publication_status NOT NULL DEFAULT 'draft',
  effective_from timestamptz NOT NULL,
  effective_until timestamptz,
  opening_fare_minor bigint NOT NULL CHECK (opening_fare_minor >= 0),
  per_kilometer_minor bigint NOT NULL CHECK (per_kilometer_minor >= 0),
  per_minute_minor bigint NOT NULL CHECK (per_minute_minor >= 0),
  minimum_fare_minor bigint NOT NULL CHECK (minimum_fare_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'TRY' CHECK (currency = 'TRY'),
  approved_by uuid REFERENCES app_users(id),
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until > effective_from),
  CHECK (
    (status IN ('draft', 'approved') AND published_at IS NULL)
    OR (status IN ('published', 'retired') AND published_at IS NOT NULL)
  ),
  CHECK (
    (status = 'draft' AND approved_by IS NULL AND approved_at IS NULL)
    OR (status <> 'draft' AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
  ),
  UNIQUE (region_code, vehicle_class, version_label)
);

CREATE INDEX tariff_versions_lookup_idx
  ON tariff_versions (region_code, vehicle_class, effective_from DESC)
  WHERE status = 'published';
