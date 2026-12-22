ALTER TABLE pets ADD COLUMN last_needs_update_at TEXT;
UPDATE pets SET last_needs_update_at = created_at WHERE last_needs_update_at IS NULL;
