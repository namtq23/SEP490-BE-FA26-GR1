-- Up Migration
ALTER TABLE bbk_travel.quotation ADD COLUMN version_reason TEXT
  CHECK (version_reason IS NULL OR (length(btrim(version_reason)) BETWEEN 1 AND 2000));

-- Down Migration
ALTER TABLE bbk_travel.quotation DROP COLUMN version_reason;
