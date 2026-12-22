-- The morning-of note to the caller who booked a meeting (Dec 21 2026 gaps review): one email asking them
-- to confirm the call with the business by phone. reminder_booker_at is when it was sent (or claimed).
-- The Worker also adds this column at runtime (src/reminders.js).
ALTER TABLE meetings ADD COLUMN reminder_booker_at INTEGER;
