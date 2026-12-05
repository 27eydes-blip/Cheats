-- Gleyde Command Center (Cloudflare D1, database "gleyde-command", binding COMMAND_DB).
-- NOT APPLIED. Apply only when ready:  npx wrangler d1 migrations apply gleyde-command --remote
-- No passwords, API keys or tokens are ever stored here. Free text is secret-redacted before it is written.
-- Systems pages, runbooks and Break glass are static files, so they keep working if this database is down.

-- Tasks board for the team. `owner` is a person id from public/command/js/content/people.js.
CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  owner       TEXT NOT NULL,
  due_on      TEXT,                                   -- YYYY-MM-DD
  status      TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','blocked','done')),
  notes       TEXT,
  created_by  TEXT NOT NULL,                          -- signed-in email
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, due_on);

-- Client and audit pipeline. The database itself refuses any stage from 'authorized' on
-- (including Active Testing) unless a signed authorization (agreement + Exhibit A) is recorded.
CREATE TABLE IF NOT EXISTS clients (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  business          TEXT NOT NULL,
  contact_name      TEXT,
  website           TEXT,                             -- bare hostname
  stage             TEXT NOT NULL DEFAULT 'lead'
                    CHECK (stage IN ('lead','booked','authorized','testing','report','fixes','paid','lost')),
  owner             TEXT,
  follow_up_on      TEXT,                             -- YYYY-MM-DD
  amount_cents      INTEGER CHECK (amount_cents IS NULL OR amount_cents >= 0),
  notes             TEXT,
  auth_signed_on    TEXT,                             -- date the client signed (YYYY-MM-DD)
  auth_signer       TEXT,                             -- who signed for the client
  auth_reference    TEXT,                             -- where the signed copy is filed (never the file itself)
  auth_recorded_by  TEXT,                             -- admin email that recorded it
  auth_recorded_at  INTEGER,
  created_by        TEXT NOT NULL,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  CHECK (stage NOT IN ('authorized','testing','report','fixes','paid') OR auth_signed_on IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_clients_stage ON clients(stage, updated_at);
CREATE INDEX IF NOT EXISTS idx_clients_follow ON clients(follow_up_on);

-- Launch checklist ticks. Item ids come from public/command/js/content/checklist.js.
CREATE TABLE IF NOT EXISTS checklist_state (
  item_id  TEXT PRIMARY KEY,
  done     INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  done_by  TEXT,
  done_at  INTEGER
);

-- Every change, under the signed-in person's own email and role.
CREATE TABLE IF NOT EXISTS admin_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          INTEGER NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role  TEXT NOT NULL CHECK (actor_role IN ('admin','team')),
  action      TEXT NOT NULL,
  target      TEXT,
  detail      TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_log_at ON admin_log(at);

-- "Who is online": last time each person loaded the Command Center.
CREATE TABLE IF NOT EXISTS presence (
  email      TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  last_seen  INTEGER NOT NULL
);
