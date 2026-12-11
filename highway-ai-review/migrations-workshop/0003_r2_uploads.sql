ALTER TABLE workshop_uploads ADD COLUMN r2_key TEXT;
ALTER TABLE workshop_uploads ADD COLUMN r2_upload_id TEXT;
ALTER TABLE workshop_upload_parts ADD COLUMN etag TEXT;
