CREATE TYPE campaign_status AS ENUM ('draft', 'approved', 'active', 'paused', 'ended');
CREATE TYPE campaign_audience AS ENUM ('all', 'passenger', 'driver');
CREATE TYPE campaign_claim_status AS ENUM ('claimed', 'approved', 'rejected');
CREATE TYPE referral_attribution_status AS ENUM ('pending', 'qualified', 'rejected');

CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,40}$'),
  title varchar(120) NOT NULL,
  description varchar(2000) NOT NULL,
  terms text NOT NULL DEFAULT '',
  image_url varchar(1000),
  audience campaign_audience NOT NULL DEFAULT 'all',
  status campaign_status NOT NULL DEFAULT 'draft',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES app_users(id),
  approved_by uuid REFERENCES app_users(id),
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (image_url IS NULL OR image_url ~ '^https://'),
  CHECK (
    (status = 'draft' AND approved_by IS NULL AND approved_at IS NULL AND published_at IS NULL)
    OR
    (status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND published_at IS NULL)
    OR
    (status IN ('active', 'paused', 'ended') AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND published_at IS NOT NULL)
  )
);

CREATE INDEX campaigns_active_window_idx
  ON campaigns (audience, starts_at, ends_at)
  WHERE status = 'active';

CREATE TABLE campaign_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  status campaign_claim_status NOT NULL DEFAULT 'claimed',
  claimed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES app_users(id),
  reviewed_at timestamptz,
  UNIQUE (campaign_id, user_id),
  CHECK (
    (status = 'claimed' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR
    (status <> 'claimed' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE TABLE user_referral_codes (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  code varchar(20) NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6,20}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE referral_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  invitee_user_id uuid NOT NULL UNIQUE REFERENCES app_users(id) ON DELETE RESTRICT,
  referral_code varchar(20) NOT NULL REFERENCES user_referral_codes(code) ON DELETE RESTRICT,
  status referral_attribution_status NOT NULL DEFAULT 'pending',
  attributed_at timestamptz NOT NULL DEFAULT now(),
  qualified_at timestamptz,
  reviewed_by uuid REFERENCES app_users(id),
  reviewed_at timestamptz,
  CHECK (inviter_user_id <> invitee_user_id),
  CHECK (
    (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
    OR
    (status <> 'pending' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);

CREATE INDEX referral_attributions_inviter_idx
  ON referral_attributions (inviter_user_id, attributed_at DESC);
