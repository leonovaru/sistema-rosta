CREATE TABLE IF NOT EXISTS weekly_planning_reviews (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 week_start TEXT NOT NULL,
 selected_focus TEXT NOT NULL DEFAULT 'balanced' CHECK(selected_focus IN ('balanced','income','life','reduce_load')),
 reflection TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(user_id,week_start)
);
CREATE INDEX IF NOT EXISTS idx_weekly_planning_reviews_user_date ON weekly_planning_reviews(user_id,week_start);
