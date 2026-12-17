CREATE TABLE user_notifications (
  id uuid PRIMARY KEY REFERENCES notification_outbox(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  template_key varchar(80) NOT NULL,
  language varchar(5) NOT NULL CHECK (language IN ('tr', 'en', 'ar')),
  template_variables jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX user_notifications_inbox_idx
  ON user_notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;
