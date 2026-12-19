-- Owners' Future page (/team/#/future): the ordered to-do list of what the owners plan to do later.
-- The Worker also creates this at runtime (ensureFutureSchema in src/cc/future.js).
CREATE TABLE IF NOT EXISTS future_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'free',
  details TEXT, why TEXT, cost TEXT, who TEXT, timing TEXT, time_needed TEXT, needs TEXT, tools TEXT, links TEXT, notes TEXT,
  done_at INTEGER, done_by INTEGER,
  created_by INTEGER, created_at INTEGER NOT NULL,
  updated_by INTEGER, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS future_tasks_position ON future_tasks (position);
-- Steps inside a bigger task, in order, each ticked off on its own.
CREATE TABLE IF NOT EXISTS future_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  done_at INTEGER, done_by INTEGER,
  created_by INTEGER, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS future_steps_task ON future_steps (task_id, position);
