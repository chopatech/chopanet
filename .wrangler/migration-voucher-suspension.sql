-- Run once only if the existing database does not yet have this column.
ALTER TABLE vouchers ADD COLUMN suspended INTEGER NOT NULL DEFAULT 0;
