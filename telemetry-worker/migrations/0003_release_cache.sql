-- BridgerDroid v3.6.1: Persist last-known real GitHub release so /v1/check never falls back to stale hardcoded tags
CREATE TABLE IF NOT EXISTS release_cache (
  repo TEXT PRIMARY KEY,
  tag_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
