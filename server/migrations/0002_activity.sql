-- 段階 4: 活動を読む希望と、数えた活動の記録（PLAN.md の決めたこと）。

-- 活動を読む希望。初めはオフ。オンにした時刻（ミリ秒）より後の活動だけを数え、オフにすると NULL に戻す。
-- オンのときだけ opted_in_at がある形を、CHECK で崩させない。
ALTER TABLE members ADD COLUMN activity_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (activity_opt_in IN (0, 1));
ALTER TABLE members ADD COLUMN opted_in_at INTEGER CHECK ((opted_in_at IS NOT NULL) = (activity_opt_in = 1));

-- 数えた活動。活動を読む希望がオンの人の分だけを書く。
-- GitHub は同じ配達を送り直すことがあるので、X-GitHub-Delivery と、その配達の中の何件目か（ordinal）で 1 回だけ書く。
-- amount は、書いたときの資源の量（shared/src/growth.ts の RESOURCES）。時刻はミリ秒。
CREATE TABLE activities (
  id INTEGER PRIMARY KEY,
  delivery_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  member_id INTEGER NOT NULL REFERENCES members (github_id),
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  UNIQUE (delivery_id, ordinal)
);
