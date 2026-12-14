-- Money tab, part 2: what the owners take out of the business (owner draws), and a category on
-- each expense. The Worker also creates these at runtime (ensureMoneySchema in src/cc/money.js).
CREATE TABLE IF NOT EXISTS owner_draws (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,     -- the owner who took the money
  amount_cents INTEGER NOT NULL,
  drawn_at INTEGER NOT NULL,
  note TEXT,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS owner_draws_time ON owner_draws (drawn_at);
ALTER TABLE expenses ADD COLUMN category TEXT;
