-- ログインした NUTMEG のメンバー。ログインのたびに書き直す（server/src/index.ts の saveMember）。
-- github_id は GitHub のアカウントの数字の ID で、画面とサーバーの MemberId（10 進の文字列）と同じ人を指す。時刻はミリ秒。
CREATE TABLE members (
  github_id INTEGER PRIMARY KEY,
  login TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar_url TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);
