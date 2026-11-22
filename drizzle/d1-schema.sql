-- InkFrame Flipbook — Cloudflare D1 (SQLite) Complete Schema
-- Jalankan manual bila perlu: npx wrangler d1 execute inkframe-db --remote --file=drizzle/d1-schema.sql

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'Reader',
  role TEXT NOT NULL DEFAULT 'user',
  preferred_lang TEXT NOT NULL DEFAULT 'id',
  backup_preference_mode TEXT NOT NULL DEFAULT 'default_global',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  title_en TEXT NOT NULL DEFAULT '',
  synopsis TEXT NOT NULL,
  synopsis_en TEXT NOT NULL DEFAULT '',
  genre TEXT NOT NULL DEFAULT 'Misteri',
  cover_image_url TEXT NOT NULL DEFAULT '',
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL DEFAULT 'Studio InkFrame',
  status TEXT NOT NULL DEFAULT 'published',
  allow_user_story_fork INTEGER NOT NULL DEFAULT 1,
  initial_state_json TEXT NOT NULL DEFAULT '{}',
  customization_json TEXT NOT NULL DEFAULT '{}',
  pages_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_story_forks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comic_id INTEGER NOT NULL,
  parent_page_number INTEGER NOT NULL,
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL DEFAULT 'Pemain',
  player_prompt TEXT NOT NULL,
  branch_title TEXT NOT NULL,
  panels_json TEXT NOT NULL DEFAULT '[]',
  choices_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS play_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comic_id INTEGER NOT NULL,
  user_uid TEXT NOT NULL,
  current_page_number INTEGER NOT NULL DEFAULT 1,
  variables_json TEXT NOT NULL DEFAULT '{}',
  history_json TEXT NOT NULL DEFAULT '[1]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(comic_id, user_uid)
);

CREATE TABLE IF NOT EXISTS user_bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_uid TEXT NOT NULL,
  comic_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_uid, comic_id)
);

CREATE TABLE IF NOT EXISTS user_gamification (
  user_uid TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'Pembaca',
  xp INTEGER NOT NULL DEFAULT 20,
  level INTEGER NOT NULL DEFAULT 1,
  pages_read INTEGER NOT NULL DEFAULT 0,
  quizzes_solved INTEGER NOT NULL DEFAULT 0,
  forks_created INTEGER NOT NULL DEFAULT 0,
  books_completed INTEGER NOT NULL DEFAULT 0,
  streak_days INTEGER NOT NULL DEFAULT 1,
  badges_json TEXT NOT NULL DEFAULT '["Pembaca Perdana"]',
  weekly_activity_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS solved_edu_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_uid TEXT NOT NULL,
  comic_id INTEGER NOT NULL,
  block_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_uid, comic_id, block_id)
);

CREATE TABLE IF NOT EXISTS developer_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_uid TEXT NOT NULL,
  user_email TEXT NOT NULL,
  user_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  portfolio_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_uid TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS book_ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comic_id INTEGER NOT NULL,
  user_uid TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL DEFAULT 'user',
  rating INTEGER NOT NULL DEFAULT 5,
  review_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'approved',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rating_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rating_id INTEGER NOT NULL,
  comic_id INTEGER NOT NULL,
  parent_reply_id INTEGER,
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'user',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blog_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Berita',
  cover_image_url TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'admin',
  status TEXT NOT NULL DEFAULT 'published',
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS blog_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  parent_comment_id INTEGER,
  author_uid TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'user',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cdn_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_key TEXT NOT NULL UNIQUE,
  owner_uid TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'r2',
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  remote_key TEXT NOT NULL,
  drive_file_id TEXT NOT NULL DEFAULT '',
  public_url TEXT NOT NULL DEFAULT '',
  proxy_url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS backup_targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_uid TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global',
  provider TEXT NOT NULL DEFAULT 'r2',
  name TEXT NOT NULL,
  config_public_json TEXT NOT NULL DEFAULT '{}',
  is_default INTEGER NOT NULL DEFAULT 0,
  last_status TEXT NOT NULL DEFAULT 'configured',
  last_tested_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS backup_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id INTEGER NOT NULL,
  owner_uid TEXT NOT NULL,
  comic_id INTEGER,
  comic_title TEXT,
  file_name TEXT NOT NULL,
  remote_object_key TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  payload_text TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS db_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  provider_type TEXT NOT NULL,
  connection_mode TEXT NOT NULL,
  host_masked TEXT NOT NULL,
  env_var_ref TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  last_health_status TEXT NOT NULL DEFAULT 'configured',
  last_latency_ms INTEGER NOT NULL DEFAULT 0,
  config_meta_json TEXT NOT NULL DEFAULT '{}',
  last_checked_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_uid TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
