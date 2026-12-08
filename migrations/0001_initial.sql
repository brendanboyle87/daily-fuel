PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  local_date TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('breakfast', 'lunch', 'dinner', 'snack')),
  food_name TEXT NOT NULL CHECK (length(food_name) BETWEEN 1 AND 100),
  calories_offered INTEGER NOT NULL CHECK (calories_offered BETWEEN 1 AND 5000),
  consumed_percent INTEGER NOT NULL CHECK (consumed_percent BETWEEN 1 AND 100),
  calories_consumed INTEGER NOT NULL CHECK (calories_consumed BETWEEN 0 AND 5000),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  logged_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS entries_local_date_idx
ON entries (local_date, occurred_at DESC);

CREATE TABLE IF NOT EXISTS favorites (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  calories_offered INTEGER NOT NULL CHECK (calories_offered BETWEEN 1 AND 5000),
  serving_label TEXT NOT NULL DEFAULT '' CHECK (length(serving_label) <= 80),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS favorites_name_idx
ON favorites (name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_events_created_idx
ON audit_events (created_at DESC);
