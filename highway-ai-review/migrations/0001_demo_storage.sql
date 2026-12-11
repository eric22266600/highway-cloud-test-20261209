CREATE TABLE demo_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL,
  document TEXT
);

INSERT INTO demo_state (id, revision, document) VALUES (1, 0, NULL);

CREATE TABLE demo_files (
  file_id TEXT NOT NULL,
  part INTEGER NOT NULL CHECK (part >= 0),
  bytes TEXT NOT NULL,
  PRIMARY KEY (file_id, part)
);

