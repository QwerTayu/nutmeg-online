-- 段階 6: 町に入った・出た時刻を記録するか（PLAN.md の決めたこと）。初めはオン。
-- 記録は町の Durable Object の SQLite に持つ。オフにすると、町がその人の記録を消し、それからは書かない。
ALTER TABLE members ADD COLUMN record_visits INTEGER NOT NULL DEFAULT 1 CHECK (record_visits IN (0, 1));
