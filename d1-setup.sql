-- Run this once in Cloudflare D1 > 5041-hours > Console.
-- It adds flexible activity categories and per-user public leaderboard visibility.

CREATE TABLE IF NOT EXISTS activity_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO activity_types (name, sort_order) VALUES
  ('FRC Meeting', 10),
  ('FTC Meeting', 20),
  ('Outreach', 30),
  ('Lego Mentoring', 40),
  ('Fundraising', 50),
  ('Remote Work', 60);

CREATE TABLE IF NOT EXISTS public_leaderboard_settings (
  user_id INTEGER PRIMARY KEY,
  visible INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_hours_user_work_date
ON hours_entries(user_id, work_date);

CREATE INDEX IF NOT EXISTS idx_hours_task_work_date
ON hours_entries(task, work_date);
