CREATE TABLE achievements (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('feed_actions', 'play_actions', 'rest_actions', 'total_care', 'quests_completed', 'friends', 'pet_level')),
  threshold INTEGER NOT NULL CHECK (threshold > 0),
  reward_xp INTEGER NOT NULL DEFAULT 0 CHECK (reward_xp >= 0),
  reward_coins INTEGER NOT NULL DEFAULT 0 CHECK (reward_coins >= 0),
  icon_key TEXT NOT NULL DEFAULT 'star',
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE pair_achievements (
  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id),
  unlocked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rewarded INTEGER NOT NULL DEFAULT 0 CHECK (rewarded IN (0, 1)),
  PRIMARY KEY (pair_id, achievement_id)
);

CREATE INDEX idx_pair_achievements_pair ON pair_achievements(pair_id, unlocked_at);

INSERT INTO achievements (id, code, title, description, metric, threshold, reward_xp, reward_coins, icon_key)
VALUES
  ('achievement-first-feed', 'first_feed', 'First little snack', 'Feed your companion for the first time.', 'feed_actions', 1, 5, 2, 'snack'),
  ('achievement-play-10', 'playful_pair', 'Playful pair', 'Play with your companion ten times.', 'play_actions', 10, 10, 5, 'sparkle'),
  ('achievement-rest-10', 'sweet-dreams', 'Sweet dreams', 'Help your companion rest ten times.', 'rest_actions', 10, 10, 5, 'moon'),
  ('achievement-quests-5', 'quest-collector', 'Quest collectors', 'Complete five shared daily quests.', 'quests_completed', 5, 20, 10, 'trophy'),
  ('achievement-first-friend', 'first_friend', 'New friends', 'Make your first friend as a pair.', 'friends', 1, 10, 5, 'heart'),
  ('achievement-level-5', 'level_five', 'Growing together', 'Reach pet level five.', 'pet_level', 5, 20, 10, 'star'),
  ('achievement-care-20', 'care_regulars', 'Always there', 'Complete twenty care actions together.', 'total_care', 20, 20, 10, 'sun');
