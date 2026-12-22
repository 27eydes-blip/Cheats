-- Follow-ups after a meeting that did not close (Tristan, Dec 22 2026: "Fix four booking gaps").
-- followup_n: how many of the three notes an owner has marked sent. followup_at: when the last one was.
-- followup_off: an owner stopped the follow-up. Nothing is sent by the site (src/cc/followups.js).
-- (src/cc/followups.js adds the same columns at run time.)
ALTER TABLE meetings ADD COLUMN followup_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE meetings ADD COLUMN followup_at INTEGER;
ALTER TABLE meetings ADD COLUMN followup_off INTEGER;
