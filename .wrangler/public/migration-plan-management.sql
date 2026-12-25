-- Run once on the existing Cloudflare D1 database before deploying the updated Worker.
ALTER TABLE packages ADD COLUMN router_id INTEGER;
ALTER TABLE packages ADD COLUMN download_mbps REAL NOT NULL DEFAULT 0;
ALTER TABLE packages ADD COLUMN upload_mbps REAL NOT NULL DEFAULT 0;
