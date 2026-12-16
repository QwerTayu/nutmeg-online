// 生存確認（PLAN.md の決めたこと）。ping と pong は JSON のメッセージの外に置く、ただの文字列。
// 確かめるスクリプトが node でじかに読むので、このファイルはほかのファイルを読み込まない。

// 画面は見えている間、PING_INTERVAL_MS ごとに PING を送り、PONG_TIMEOUT_MS 以内に PONG が来なければ、切ってつなぎ直す。
// サーバーは PING に自動で PONG を返す（Durable Object を起こさない）。
export const PING = "ping";
export const PONG = "pong";
export const PING_INTERVAL_MS = 20_000;
export const PONG_TIMEOUT_MS = 10_000;

// サーバーは人がいる間、STALE_SWEEP_MS ごとに、最後の PING（まだなければ、つないだ時刻）から STALE_AFTER_MS より長くたった socket を
// CLOSE_STALE で閉じ、ほかの人に left を流す。電波が切れて、閉じたことも伝わらずに残った socket を片づける。
export const STALE_SWEEP_MS = 30_000;
export const STALE_AFTER_MS = 60_000;
export const CLOSE_STALE = 4001;
