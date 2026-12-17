ALTER TABLE ride_message_translations
  ADD COLUMN attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  ADD COLUMN max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN locked_at timestamptz;

CREATE INDEX ride_message_translation_retry_idx
  ON ride_message_translations (next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed');
