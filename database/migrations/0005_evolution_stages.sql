CREATE TABLE evolution_stages (
  species TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('egg', 'baby', 'child', 'teen', 'adult')),
  min_level INTEGER NOT NULL CHECK (min_level >= 1),
  PRIMARY KEY (species, stage),
  UNIQUE (species, min_level)
);

INSERT INTO evolution_stages (species, stage, min_level)
VALUES
  ('sproutling', 'egg', 1),
  ('sproutling', 'baby', 2),
  ('sproutling', 'child', 5),
  ('sproutling', 'teen', 10),
  ('sproutling', 'adult', 20);
