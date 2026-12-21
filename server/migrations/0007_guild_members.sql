ALTER TABLE guilds ADD COLUMN members INTEGER NOT NULL DEFAULT 0
  CHECK (typeof(members) = 'integer' AND members >= 0);
