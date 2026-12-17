CREATE TYPE message_translation_status AS ENUM ('pending', 'ready', 'failed');

CREATE TABLE ride_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES rides(id) ON DELETE RESTRICT,
  sender_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  recipient_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  source_language varchar(5) NOT NULL CHECK (source_language IN ('tr', 'en', 'ar')),
  idempotency_key varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ride_id, sender_user_id, idempotency_key),
  CHECK (sender_user_id <> recipient_user_id)
);

CREATE INDEX ride_messages_history_idx
  ON ride_messages (ride_id, created_at DESC, id DESC);

CREATE TABLE ride_message_translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES ride_messages(id) ON DELETE RESTRICT,
  target_language varchar(5) NOT NULL CHECK (target_language IN ('tr', 'en', 'ar')),
  status message_translation_status NOT NULL DEFAULT 'pending',
  translated_body text,
  provider_id varchar(80),
  translated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, target_language),
  CHECK (
    (status = 'ready' AND translated_body IS NOT NULL AND provider_id IS NOT NULL AND translated_at IS NOT NULL)
    OR
    (status IN ('pending', 'failed') AND translated_body IS NULL)
  )
);

CREATE TABLE ride_message_rate_limits (
  sender_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL,
  message_count integer NOT NULL CHECK (message_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sender_user_id, window_started_at)
);
