-- D1 schema for the daily "Guess where" game (worker/).
-- Apply with: npx wrangler d1 execute randommap-game --remote --file=schema.sql

-- One row per UTC day: the stop chosen for that day's puzzle. The answer
-- never leaves the Worker until a player finishes.
CREATE TABLE IF NOT EXISTS puzzles (
  day TEXT PRIMARY KEY,            -- 'YYYY-MM-DD' (UTC)
  stop_n INTEGER NOT NULL UNIQUE,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  name TEXT,
  country TEXT,
  cc TEXT,
  continent TEXT,
  elevation_ft REAL,
  temp_f REAL,
  t INTEGER NOT NULL,              -- when the bot was there (unix seconds)
  created_at INTEGER NOT NULL
);

-- Anonymous players: a random ID kept in the browser, plus an optional nickname.
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  nickname TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS games (
  day TEXT NOT NULL,
  player_id TEXT NOT NULL,
  guesses TEXT NOT NULL DEFAULT '[]', -- JSON: [{ lat, lon, mi, bearing, arrow }]
  n_guesses INTEGER NOT NULL DEFAULT 0,
  best_mi REAL,
  solved INTEGER NOT NULL DEFAULT 0,
  finished INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  PRIMARY KEY (day, player_id)
);
CREATE INDEX IF NOT EXISTS games_board ON games (day, finished, solved, n_guesses, best_mi);
CREATE INDEX IF NOT EXISTS games_player ON games (player_id, day);
