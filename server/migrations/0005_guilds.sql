CREATE TABLE guilds (
  plot INTEGER PRIMARY KEY CHECK(plot BETWEEN 1 AND 9),
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('PJ', 'TM')),
  color TEXT NOT NULL
);
CREATE TABLE guild_repositories (
  repository TEXT PRIMARY KEY COLLATE NOCASE,
  plot INTEGER NOT NULL REFERENCES guilds(plot)
);
ALTER TABLE activities ADD COLUMN repository TEXT;
