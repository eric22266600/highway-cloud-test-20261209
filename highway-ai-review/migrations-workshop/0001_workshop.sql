CREATE TABLE workshop_state (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  document TEXT
);
CREATE TABLE workshop_files (
  owner TEXT NOT NULL,
  file_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  PRIMARY KEY (owner, file_id)
);
CREATE TABLE workshop_ai_budget (
  day TEXT NOT NULL,
  owner TEXT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (day, owner)
);
