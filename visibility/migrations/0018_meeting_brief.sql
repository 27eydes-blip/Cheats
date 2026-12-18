-- The closing brief (Tristan, 2026-12-18): everything the owners need for the closing meeting,
-- filled in by whoever books from /team. JSON of the MEETINGS.closingBrief answers in config.js.
-- The Worker also adds this column at runtime (ensureSchema in src/cc/api.js).
ALTER TABLE meetings ADD COLUMN brief TEXT;
