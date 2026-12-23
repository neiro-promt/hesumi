-- Append-only provenance for account-owned character acquisition.
-- Source values are intentionally extensible; only starter_selection is active in this milestone.

CREATE TABLE account_character_acquisitions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_instance_id TEXT NOT NULL,
  character_id TEXT NOT NULL CHECK (character_id IN (
    'kitten', 'dog', 'rabbit', 'dragon', 'slime', 'panda', 'ghost', 'turtle'
  )),
  source TEXT NOT NULL CHECK (length(trim(source)) BETWEEN 1 AND 64),
  source_reference TEXT CHECK (source_reference IS NULL OR length(source_reference) <= 128),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  acquired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (character_instance_id)
);

CREATE UNIQUE INDEX idx_account_character_acquisitions_one_starter
  ON account_character_acquisitions(user_id)
  WHERE source = 'starter_selection';

CREATE INDEX idx_account_character_acquisitions_user
  ON account_character_acquisitions(user_id, acquired_at, id);
