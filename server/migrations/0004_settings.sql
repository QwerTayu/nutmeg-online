ALTER TABLE members ADD COLUMN settings_confirmed INTEGER NOT NULL DEFAULT 0 CHECK (settings_confirmed IN (0, 1));
UPDATE members SET activity_opt_in = 0, opted_in_at = NULL WHERE settings_confirmed = 0;
