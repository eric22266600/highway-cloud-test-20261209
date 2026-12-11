CREATE TABLE workshop_uploads (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  project TEXT NOT NULL,
  role TEXT NOT NULL,
  name TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha TEXT NOT NULL,
  pages INTEGER NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, id),
  UNIQUE (owner, project, role, sha)
);

CREATE TABLE workshop_upload_parts (
  owner TEXT NOT NULL,
  upload_id TEXT NOT NULL,
  part INTEGER NOT NULL,
  bytes TEXT NOT NULL,
  PRIMARY KEY (owner, upload_id, part)
);

CREATE TABLE workshop_upload_pages (
  owner TEXT NOT NULL,
  upload_id TEXT NOT NULL,
  page INTEGER NOT NULL,
  lines TEXT NOT NULL,
  PRIMARY KEY (owner, upload_id, page)
);
