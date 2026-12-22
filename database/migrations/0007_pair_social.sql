CREATE TABLE pair_friend_codes (
  pair_id TEXT PRIMARY KEY REFERENCES pairs(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE pair_friendships (
  id TEXT PRIMARY KEY,
  pair_low_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  pair_high_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  requester_pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  addressee_pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  requested_by_user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'blocked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (pair_low_id < pair_high_id),
  CHECK (
    (requester_pair_id = pair_low_id AND addressee_pair_id = pair_high_id) OR
    (requester_pair_id = pair_high_id AND addressee_pair_id = pair_low_id)
  ),
  UNIQUE (pair_low_id, pair_high_id)
);

CREATE INDEX idx_pair_friendships_incoming ON pair_friendships(addressee_pair_id, status, created_at);
CREATE INDEX idx_pair_friendships_outgoing ON pair_friendships(requester_pair_id, status, created_at);
