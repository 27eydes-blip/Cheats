-- The client's own numbers for each month (calls and clicks from their Google listing, enquiries they
-- counted), typed in by an owner and shown at the top of the monthly report (CLIENT_NUMBERS in config.js).
-- Also made at runtime in src/cc/client-extras.js.
CREATE TABLE IF NOT EXISTS client_numbers (
  client_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  key TEXT NOT NULL,
  value INTEGER NOT NULL,
  user_id INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (client_id, month, key)
);
