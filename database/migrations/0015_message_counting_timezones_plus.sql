-- Additive message counting, timezone settings and server-owned Plus entitlement.
-- Existing account, character, wallet, inventory and legacy pair data is untouched.

ALTER TABLE account_profiles
  ADD COLUMN time_zone TEXT NOT NULL DEFAULT 'UTC';

ALTER TABLE account_profiles
  ADD COLUMN time_zone_set_at TEXT;

CREATE TABLE telegram_group_settings (
  chat_id TEXT PRIMARY KEY,
  time_zone TEXT NOT NULL,
  time_zone_set_by_user_id INTEGER NOT NULL REFERENCES users(id),
  confirmed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE account_message_usage_state (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  time_zone TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  counted_messages INTEGER NOT NULL DEFAULT 0 CHECK (counted_messages BETWEEN 0 AND 5000),
  reset_at_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE telegram_group_message_usage_state (
  chat_id TEXT PRIMARY KEY,
  time_zone TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  counted_messages INTEGER NOT NULL DEFAULT 0 CHECK (counted_messages BETWEEN 0 AND 7500),
  reset_at_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE telegram_counted_messages (
  update_id INTEGER NOT NULL UNIQUE,
  chat_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_scope TEXT NOT NULL CHECK (usage_scope IN ('account', 'group')),
  usage_date TEXT NOT NULL,
  counted INTEGER NOT NULL DEFAULT 0 CHECK (counted IN (0, 1)),
  received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (chat_id, message_id)
);

CREATE INDEX idx_telegram_counted_messages_user
  ON telegram_counted_messages(user_id, received_at);

-- This table is the only server-authoritative Plus source.
-- It remains empty until a verified Telegram Stars purchase flow is implemented.
CREATE TABLE account_plus_subscriptions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider = 'telegram_stars'),
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'revoked')),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  telegram_payment_charge_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_account_plus_subscriptions_user_expiry
  ON account_plus_subscriptions(user_id, status, expires_at);
