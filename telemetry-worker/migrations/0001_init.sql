-- BridgerBase (BridgerDroid v3.4.0) Index-First D1 SQLite Schema
-- Every query targets an explicit PRIMARY KEY or composite index (zero full-table scans).

CREATE TABLE IF NOT EXISTS daily_stats (
  date TEXT NOT NULL,
  platform TEXT NOT NULL,
  version TEXT NOT NULL,
  active_count INTEGER NOT NULL DEFAULT 0,
  new_installs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, platform, version)
);

CREATE TABLE IF NOT EXISTS site_visits (
  date TEXT NOT NULL,
  page TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  unique_sessions INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, page)
);

CREATE TABLE IF NOT EXISTS github_snapshots (
  date TEXT PRIMARY KEY,
  exe_downloads INTEGER NOT NULL DEFAULT 0,
  apk_downloads INTEGER NOT NULL DEFAULT 0,
  dmg_downloads INTEGER NOT NULL DEFAULT 0,
  zip_downloads INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  views_14d INTEGER NOT NULL DEFAULT 0,
  clones_14d INTEGER NOT NULL DEFAULT 0,
  per_version_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room TEXT NOT NULL,
  nickname TEXT NOT NULL,
  device_tag TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  is_creator INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  reply_to_id INTEGER,
  upvotes INTEGER NOT NULL DEFAULT 0,
  session_token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_room_id ON chat_messages (room, id);
CREATE INDEX IF NOT EXISTS idx_chat_pinned ON chat_messages (room, is_pinned, id DESC);
CREATE INDEX IF NOT EXISTS idx_chat_created ON chat_messages (created_at);

CREATE TABLE IF NOT EXISTS feedback_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  message TEXT NOT NULL,
  device_model TEXT NOT NULL DEFAULT '',
  android_ver TEXT NOT NULL DEFAULT '',
  windows_ver TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  crash_log TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'web',
  public_roadmap INTEGER NOT NULL DEFAULT 0,
  session_token_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fb_status_id ON feedback_items (status, id DESC);
CREATE INDEX IF NOT EXISTS idx_fb_roadmap ON feedback_items (public_roadmap, id DESC);
CREATE INDEX IF NOT EXISTS idx_fb_created ON feedback_items (created_at);

CREATE TABLE IF NOT EXISTS moderation_bans (
  session_token_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_reset ON rate_limits (reset_at);

CREATE TABLE IF NOT EXISTS owner_alert_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  master_enabled INTEGER NOT NULL DEFAULT 1,
  wa_enabled INTEGER NOT NULL DEFAULT 1,
  ntfy_enabled INTEGER NOT NULL DEFAULT 1,
  extra_enabled INTEGER NOT NULL DEFAULT 0,
  alert_crash INTEGER NOT NULL DEFAULT 1,
  alert_feedback INTEGER NOT NULL DEFAULT 1,
  alert_chat INTEGER NOT NULL DEFAULT 0,
  chat_cooldown_min INTEGER NOT NULL DEFAULT 10,
  quiet_start_ist INTEGER NOT NULL DEFAULT 23,
  quiet_end_ist INTEGER NOT NULL DEFAULT 8,
  last_chat_alert_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO owner_alert_settings (id) VALUES (1);
