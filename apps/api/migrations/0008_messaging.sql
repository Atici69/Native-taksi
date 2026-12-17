ALTER TABLE app_users
  ADD COLUMN auto_translate_messages boolean NOT NULL DEFAULT false;

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid REFERENCES rides(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

CREATE TABLE conversation_participants (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  sender_user_id uuid NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  source_language varchar(5) NOT NULL CHECK (source_language IN ('tr', 'en', 'ar')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (conversation_id, sender_user_id)
    REFERENCES conversation_participants(conversation_id, user_id)
    ON DELETE RESTRICT
);

CREATE INDEX messages_conversation_history_idx
  ON messages (conversation_id, created_at DESC, id DESC);

CREATE TABLE message_translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE RESTRICT,
  recipient_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  target_language varchar(5) NOT NULL CHECK (target_language IN ('tr', 'en', 'ar')),
  translated_body text NOT NULL CHECK (char_length(translated_body) BETWEEN 1 AND 4000),
  provider_id varchar(120) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, recipient_user_id, target_language)
);

CREATE FUNCTION prevent_message_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Messages and translations are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER messages_no_update_delete
BEFORE UPDATE OR DELETE ON messages
FOR EACH ROW EXECUTE FUNCTION prevent_message_mutation();

CREATE TRIGGER message_translations_no_update_delete
BEFORE UPDATE OR DELETE ON message_translations
FOR EACH ROW EXECUTE FUNCTION prevent_message_mutation();
