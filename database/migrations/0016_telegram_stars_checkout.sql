-- Telegram Stars one-time Plus checkout and auditable payment ledger.
-- This migration is additive. It does not alter existing account, character, wallet or inventory rows.

CREATE TABLE telegram_star_orders (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  payload TEXT NOT NULL UNIQUE,
  amount INTEGER NOT NULL CHECK (amount = 200),
  currency TEXT NOT NULL CHECK (currency = 'XTR'),
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
  invoice_url TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at TEXT
);

CREATE INDEX idx_telegram_star_orders_user
  ON telegram_star_orders(user_id, created_at DESC);

CREATE TABLE telegram_star_payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES telegram_star_orders(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  telegram_payment_charge_id TEXT NOT NULL UNIQUE,
  update_id INTEGER NOT NULL UNIQUE,
  amount INTEGER NOT NULL CHECK (amount = 200),
  currency TEXT NOT NULL CHECK (currency = 'XTR'),
  status TEXT NOT NULL CHECK (status IN ('paid', 'refunded')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  refunded_at TEXT
);

CREATE INDEX idx_telegram_star_payments_user
  ON telegram_star_payments(user_id, created_at DESC);

CREATE TABLE telegram_star_precheckout_queries (
  query_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES telegram_star_orders(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  approved INTEGER NOT NULL CHECK (approved IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
