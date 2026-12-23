-- Group discovery is based on messages received by the bot.
-- Message text is intentionally not stored; counting rules are implemented separately.

CREATE TABLE telegram_group_memberships (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  chat_title TEXT,
  chat_type TEXT NOT NULL CHECK (chat_type IN ('group', 'supergroup')),
  first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, chat_id)
);

CREATE INDEX idx_telegram_group_memberships_chat
  ON telegram_group_memberships(chat_id, user_id);
