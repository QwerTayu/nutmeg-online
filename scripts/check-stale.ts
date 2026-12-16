import { CLOSE_STALE, PING_INTERVAL_MS, STALE_AFTER_MS, STALE_SWEEP_MS } from "../shared/src/heartbeat.ts";
import { freshMemberId } from "./dev-session.ts";
import { Peer, check, sleep, within } from "./peer.ts";

// 黙って死んだ socket（電波が切れ、閉じたことも伝わらないスマホ）を、サーバーが閉じるかを確かめる。
// 最後の ping から STALE_AFTER_MS たった socket を、STALE_SWEEP_MS ごとの見回りで閉じるので、60〜90 秒かかる。
// 遅いので、ほかの確かめには入れず、pnpm check:stale で打つ。

const BASE_URL = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
// 見回りの alarm が遅れて動く分の余裕。
const SLACK_MS = 10_000;
// 手元の wrangler dev では、サーバーが閉じた S の close は、Node に約 10 秒遅れて届く（これだけを打って測った）。
// ほかの確かめを同時に打っていると、15 秒を超えたことがある（測った）。
const CLOSE_TIMEOUT_MS = 30_000;

async function main(): Promise<void> {
  const silentId = freshMemberId();
  const watcherId = freshMemberId();
  // サーバーがつないだ時刻は、これより後になる。
  const connectingAt = Date.now();
  const silent = await Peer.connect(BASE_URL, "テスト 黙る S", silentId);
  await silent.next("snapshot");
  const watcher = await Peer.connect(BASE_URL, "テスト 見る W", watcherId);
  await watcher.next("snapshot");

  // W は画面と同じく ping を送り続ける。S は ping を送らず、閉じもしない。
  const pongs: boolean[] = [];
  const beat = async () => {
    pongs.push(await watcher.ping());
  };
  await beat();
  const beating = setInterval(beat, PING_INTERVAL_MS);

  const limit = STALE_AFTER_MS + STALE_SWEEP_MS + SLACK_MS;
  console.log(`    S が閉じられるのを、つないでから ${limit / 1000} 秒まで待つ`);
  const left = await watcher.next("left", (message) => message.memberId === silentId, limit).catch(() => undefined);
  const elapsed = Date.now() - connectingAt;
  check(left !== undefined, `ping を送らない S は、${limit / 1000} 秒以内にサーバーに閉じられ、W に S の left が届く`, {
    elapsed,
  });
  check(
    elapsed > STALE_AFTER_MS,
    `S が閉じられるのは、つないでから ${STALE_AFTER_MS / 1000} 秒より後（${(elapsed / 1000).toFixed(1)} 秒）`,
  );
  // S は自分では閉じていないので、閉じかけ（CLOSING）になっていれば、サーバーから Close が届いている。
  let closing = false;
  for (let waited = 0; waited < 1000 && !closing; waited += 50) {
    closing = silent.readyState === WebSocket.CLOSING || silent.readyState === WebSocket.CLOSED;
    if (!closing) await sleep(50);
  }
  check(closing, "S は自分では閉じていないのに、left が届いたときには、サーバーからの Close で閉じかけている", silent.readyState);
  const closed = await within(silent.closed, CLOSE_TIMEOUT_MS);
  const closeDelay = ((Date.now() - connectingAt - elapsed) / 1000).toFixed(1);
  check(closed?.code === CLOSE_STALE, `S の socket は ${CLOSE_STALE} で閉じられる（S に close が届いたのは left の ${closeDelay} 秒後）`, {
    code: closed?.code,
    reason: closed?.reason,
  });

  // W は S と同じころにつないだが、ping を送り続けたので閉じられない。
  clearInterval(beating);
  check(pongs.length >= 4 && pongs.every(Boolean), "ping を送り続けた W には、どの ping にも pong が返る", pongs);
  const newcomer = await Peer.connect(BASE_URL, "テスト 入る X", freshMemberId());
  const { members } = await newcomer.next("snapshot");
  const ids: string[] = members.map((member) => member.memberId);
  check(
    ids.includes(watcherId) && !ids.includes(silentId),
    "あとから入った人の snapshot に、ping を送り続けた W はいて、閉じられた S はいない",
    { watcher: ids.includes(watcherId), silent: ids.includes(silentId) },
  );
  await Promise.all([watcher.close(), newcomer.close()]);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
