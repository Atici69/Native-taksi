ALTER TABLE app_users ALTER COLUMN password_hash DROP NOT NULL;

CREATE TYPE session_token_type AS ENUM ('access', 'refresh');

CREATE TABLE auth_otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 varchar(16) NOT NULL,
  code_hmac char(64) NOT NULL CHECK (code_hmac ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  CHECK (attempts <= max_attempts)
);

CREATE INDEX auth_otp_phone_created_idx
  ON auth_otp_challenges (phone_e164, created_at DESC);
CREATE INDEX auth_otp_expiry_idx ON auth_otp_challenges (expires_at);

CREATE TABLE auth_otp_rate_limits (
  subject_hash char(64) NOT NULL CHECK (subject_hash ~ '^[a-f0-9]{64}$'),
  action varchar(40) NOT NULL,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_hash, action, window_started_at)
);

CREATE TABLE user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_family_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  token_type session_token_type NOT NULL,
  token_hash char(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by_token_hash char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (replaced_by_token_hash IS NULL OR token_type = 'refresh')
);

CREATE INDEX user_sessions_user_active_idx
  ON user_sessions (user_id, expires_at DESC)
  WHERE revoked_at IS NULL;
CREATE INDEX user_sessions_family_idx ON user_sessions (session_family_id, created_at DESC);

COMMENT ON COLUMN app_users.password_hash IS
  'Deprecated nullable field; TAG authentication is OTP based. Do not populate with a plaintext or placeholder value.';
