-- Meeting reminders (Tristan, Dec 20 2026, after the first no-show): the prospect gets an email 24 hours
-- and about an hour before the call, each with a "Pick a new time" link (/m/<manage_token>) where they
-- can move or cancel the call. The Worker also adds these at runtime (src/reminders.js).
ALTER TABLE meetings ADD COLUMN manage_token TEXT;
ALTER TABLE meetings ADD COLUMN prospect_tz TEXT;
ALTER TABLE meetings ADD COLUMN reminder_day_at INTEGER;
ALTER TABLE meetings ADD COLUMN reminder_hour_at INTEGER;
ALTER TABLE meetings ADD COLUMN reschedules INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS meetings_manage_token ON meetings(manage_token);
