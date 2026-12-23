-- Account-owned HESUMI foundation.
-- Additive only: legacy pair tables and their data remain untouched.
-- No character, wallet, or profile rows are seeded by this migration.

CREATE TABLE account_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  primary_group_id TEXT,
  total_counted_messages INTEGER NOT NULL DEFAULT 0 CHECK (total_counted_messages >= 0),
  pending_messages INTEGER NOT NULL DEFAULT 0 CHECK (pending_messages >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE account_characters (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL CHECK (character_id IN (
    'kitten', 'dog', 'rabbit', 'dragon', 'slime', 'panda', 'ghost', 'turtle'
  )),
  stage TEXT NOT NULL DEFAULT 'egg' CHECK (stage IN ('egg', 'baby', 'child', 'teen', 'adult')),
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (id, user_id)
);

CREATE UNIQUE INDEX idx_account_characters_one_active
  ON account_characters(user_id)
  WHERE is_active = 1;

CREATE INDEX idx_account_characters_user
  ON account_characters(user_id, created_at);

CREATE TABLE account_coin_wallets (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL CHECK (balance >= 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE account_coin_ledger (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount <> 0),
  reason TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_account_coin_ledger_user
  ON account_coin_ledger(user_id, created_at);

CREATE TABLE account_daily_message_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date TEXT NOT NULL,
  counted_messages INTEGER NOT NULL DEFAULT 0 CHECK (counted_messages >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, usage_date)
);

CREATE TABLE telegram_processed_updates (
  update_id INTEGER PRIMARY KEY,
  processed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
