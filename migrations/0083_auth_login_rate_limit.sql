-- Per email + source IP pair login throttling. The identifier is a SHA-256 hash;
-- raw email addresses and IP addresses are never stored in this table.
CREATE TABLE IF NOT EXISTS auth_login_attempts (
  identifier_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_login_attempts_updated_at
  ON auth_login_attempts(updated_at);
