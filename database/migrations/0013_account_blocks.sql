-- Personal account blocks. A block is directional in storage;
-- matchmaking/invitation checks must treat either direction as a mutual exclusion.

CREATE TABLE account_blocks (
  blocker_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (blocker_user_id, blocked_user_id),
  CHECK (blocker_user_id <> blocked_user_id)
);

CREATE INDEX idx_account_blocks_blocked
  ON account_blocks(blocked_user_id, blocker_user_id);
