-- Enable automatic Cash Sales recording for existing batch-printed vouchers.
-- Safe to run more than once. Online-payment vouchers remain excluded by payment_id.
UPDATE vouchers SET cash_recordable=1 WHERE cash_recordable=0 AND payment_id IS NULL;
