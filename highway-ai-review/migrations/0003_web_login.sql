CREATE TABLE IF NOT EXISTS web_login_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS web_login_sessions_expiry ON web_login_sessions(expires_at);

CREATE TABLE IF NOT EXISTS web_login_attempts (
  source_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS web_login_attempts_expiry ON web_login_attempts(expires_at);
