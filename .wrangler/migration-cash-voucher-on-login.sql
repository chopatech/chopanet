-- Cash sales are recorded only after a successful hotspot login.
ALTER TABLE vouchers ADD COLUMN cash_recordable INTEGER NOT NULL DEFAULT 1;
-- Remove incorrect pre-login cash sales created by the old eager-recording logic.
DELETE FROM voucher_sales WHERE voucher_id IN (SELECT id FROM vouchers WHERE activated_at IS NULL);
