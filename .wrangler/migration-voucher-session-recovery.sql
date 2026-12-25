-- Apply once to the existing Chopanet D1 database.
-- Store the purchased duration so later package edits cannot change an issued voucher.
ALTER TABLE vouchers ADD COLUMN duration_seconds INTEGER;
UPDATE vouchers SET duration_seconds = (SELECT duration_minutes * 60 FROM packages WHERE packages.id = vouchers.package_id)
WHERE duration_seconds IS NULL;
