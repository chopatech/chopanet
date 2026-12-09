-- Run once on the existing production D1 database.
ALTER TABLE vouchers ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;
