-- "Keep me signed in" on /team: 1 = the sign-in lasts SESSIONS.keepSignedInDays and renews when /team opens.
-- The Worker also adds this column at runtime (ensureSchema), so this file only keeps a fresh database in step.
ALTER TABLE sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 0;
