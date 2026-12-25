-- Run once on an existing D1 database after the suspension migration (if needed).
ALTER TABLE vouchers ADD COLUMN activated_at INTEGER;
ALTER TABLE vouchers ADD COLUMN expires_at INTEGER;
