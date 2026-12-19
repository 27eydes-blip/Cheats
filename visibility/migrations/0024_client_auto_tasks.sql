-- The Future tab's "Clients need" list (Tristan, Dec 19 2026): the site adds each client's monthly work
-- (website check, AI answers, listings, last month's report) and missing details as tasks by itself.
-- This table remembers which tasks it added, so each one is added once and ticked off when the work is done.
-- Also created by the Worker (EXTRA_TABLES in src/cc/client-extras.js).
CREATE TABLE IF NOT EXISTS client_auto_tasks (client_id INTEGER NOT NULL, key TEXT NOT NULL, task_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (client_id, key));
