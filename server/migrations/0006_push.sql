CREATE TABLE push_devices (
  endpoint TEXT PRIMARY KEY,
  member INTEGER NOT NULL REFERENCES members(github_id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL
);
CREATE TABLE push_settings (
  member INTEGER PRIMARY KEY REFERENCES members(github_id) ON DELETE CASCADE,
  selected TEXT,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL
);
