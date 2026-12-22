ALTER TABLE quests ADD COLUMN required_action TEXT CHECK (required_action IN ('feed', 'play', 'rest') OR required_action IS NULL);

INSERT INTO quests (id, code, title, description, reward_xp, reward_coins, required_action)
VALUES
  ('quest-daily-feed', 'daily_feed', 'A little snack', 'Feed your shared companion once today.', 5, 3, 'feed'),
  ('quest-daily-play', 'daily_play', 'Play together', 'Play with your shared companion once today.', 5, 3, 'play'),
  ('quest-daily-rest', 'daily_rest', 'Sweet dreams', 'Let your shared companion rest once today.', 5, 3, 'rest');
