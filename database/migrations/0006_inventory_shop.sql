CREATE TABLE items (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('clothing', 'accessory', 'furniture', 'wallpaper', 'flooring', 'consumable')),
  slot TEXT CHECK (slot IN ('head', 'body', 'face', 'back', 'feet') OR slot IS NULL),
  price_coins INTEGER NOT NULL DEFAULT 0 CHECK (price_coins >= 0),
  rarity TEXT NOT NULL DEFAULT 'common' CHECK (rarity IN ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  asset_key TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  stackable INTEGER NOT NULL DEFAULT 0 CHECK (stackable IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE pair_inventory (
  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  acquired_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (pair_id, item_id)
);

CREATE TABLE shop_purchases (
  idempotency_key TEXT PRIMARY KEY,
  pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  price_coins INTEGER NOT NULL CHECK (price_coins >= 0),
  purchased_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE pet_equipment (
  pair_id TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('head', 'body', 'face', 'back', 'feet')),
  item_id TEXT NOT NULL,
  equipped_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (pair_id, slot),
  FOREIGN KEY (pair_id, item_id) REFERENCES pair_inventory(pair_id, item_id) ON DELETE CASCADE
);

CREATE INDEX idx_items_active_category ON items(active, category);
CREATE INDEX idx_inventory_pair ON pair_inventory(pair_id);
CREATE INDEX idx_shop_purchases_pair ON shop_purchases(pair_id, purchased_at);

CREATE TABLE room_placements (
  id TEXT PRIMARY KEY,
  pair_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  x INTEGER NOT NULL CHECK (x BETWEEN 0 AND 9),
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 9),
  layer INTEGER NOT NULL DEFAULT 0 CHECK (layer BETWEEN 0 AND 3),
  rotation INTEGER NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270)),
  placed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (pair_id, item_id),
  FOREIGN KEY (pair_id, item_id) REFERENCES pair_inventory(pair_id, item_id) ON DELETE CASCADE
);

CREATE TABLE room_settings (
  pair_id TEXT PRIMARY KEY REFERENCES pairs(id) ON DELETE CASCADE,
  wallpaper_item_id TEXT,
  flooring_item_id TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pair_id, wallpaper_item_id) REFERENCES pair_inventory(pair_id, item_id),
  FOREIGN KEY (pair_id, flooring_item_id) REFERENCES pair_inventory(pair_id, item_id)
);

CREATE INDEX idx_room_placements_pair_layer ON room_placements(pair_id, layer, y, x);
