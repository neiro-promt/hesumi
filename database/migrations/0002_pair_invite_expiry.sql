ALTER TABLE pairs ADD COLUMN invite_expires_at TEXT;
CREATE INDEX idx_pairs_invite_expiry ON pairs(status, invite_expires_at);
