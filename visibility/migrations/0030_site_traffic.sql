-- Visitor counting for the public pages (Dec 21 2026 gaps review), our own count with no cookies.
-- site_views: one row per day (Eastern), page and source, with how many views and how many visitors.
-- site_visitors: a one-way hash per visitor per day, only so a person is counted once a day. The daily
-- cron deletes every earlier day's rows. No IP address is stored.
-- The Worker also makes these tables at runtime (src/traffic.js).
CREATE TABLE IF NOT EXISTS site_views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  source TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, source)
);
CREATE TABLE IF NOT EXISTS site_visitors (
  day TEXT NOT NULL,
  hash TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, hash)
);
