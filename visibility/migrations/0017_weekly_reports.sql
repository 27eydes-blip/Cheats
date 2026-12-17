-- The owners' weekly numbers email (src/cc/weekly.js): one row per week already sent, so a repeat
-- cron run for the same week sends nothing. week_start = Monday 00:00 Eastern, in milliseconds.
-- CREATE TABLE IF NOT EXISTS so the Worker can also create it on first use.
CREATE TABLE IF NOT EXISTS weekly_reports (week_start INTEGER PRIMARY KEY, sent_at INTEGER NOT NULL);
