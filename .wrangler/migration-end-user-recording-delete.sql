-- Run once against the same remote D1 database used by the CHOPANET Worker.
-- deleted_at hides a deleted customer from End Users while preserving payment history.
ALTER TABLE vouchers ADD COLUMN deleted_at INTEGER;
ALTER TABLE vouchers ADD COLUMN last_login_at INTEGER;
CREATE INDEX IF NOT EXISTS i_v_deleted ON vouchers(org_id, deleted_at, id);
