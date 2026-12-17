CREATE TYPE notification_channel AS ENUM ('push', 'in_app', 'email', 'sms');
CREATE TYPE notification_delivery_status AS ENUM ('pending', 'processing', 'sent', 'failed');

CREATE TABLE notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(128) NOT NULL UNIQUE,
  recipient_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  channel notification_channel NOT NULL,
  template_key varchar(80) NOT NULL CHECK (template_key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  language varchar(5) NOT NULL CHECK (language IN ('tr', 'en', 'ar')),
  template_variables jsonb NOT NULL DEFAULT '{}'::jsonb,
  status notification_delivery_status NOT NULL DEFAULT 'pending',
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 8 CHECK (max_attempts BETWEEN 1 AND 20),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  sent_at timestamptz,
  provider_id varchar(120),
  provider_message_id varchar(200),
  last_error_code varchar(100),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'processing' AND locked_at IS NOT NULL)
    OR (status <> 'processing' AND locked_at IS NULL)
  ),
  CHECK (
    (status = 'sent' AND sent_at IS NOT NULL AND provider_id IS NOT NULL)
    OR (status <> 'sent' AND sent_at IS NULL)
  )
);

CREATE INDEX notification_outbox_pending_idx
  ON notification_outbox (next_attempt_at, created_at)
  WHERE status = 'pending';

CREATE TABLE user_notification_preferences (
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  channel notification_channel NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, channel)
);
