CREATE TABLE device_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  platform varchar(12) NOT NULL CHECK (platform IN ('android', 'ios')),
  token text NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 32 AND 4096),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX device_push_tokens_active_user_idx
  ON device_push_tokens (user_id, platform)
  WHERE revoked_at IS NULL;
