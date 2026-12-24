-- Run once on the existing Cloudflare D1 database.
ALTER TABLE vouchers ADD COLUMN is_bonus INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS i_v_bonus ON vouchers(org_id,is_bonus,status);
