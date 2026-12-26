import { type Motion, walkEndsAt } from "../shared/src/motion.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, freshMemberId, freshTown, signedSession } from "./dev-session.ts";
import { localD1 } from "./local-d1.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR } from "./town.ts";

const base = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
const town = freshTown();
const memberId = freshMemberId();
const session = signedSession({ memberId, name: "旅人", login: "octocat" });
const peer = await Peer.connect(base, "旅人", memberId, { town });
const last = new Map<string, Motion>();
const ids = new Set<string>();
try {
  const snapshot = await peer.next("snapshot");
  const bots = snapshot.members.filter(p => p.bot);
  for (const bot of bots) ids.add(bot.memberId);
  check(snapshot.members.length === 4 && ids.size === 3 && !ids.has(memberId), "人が 1 人、ボットが 3 人いる");
  check(snapshot.voyage?.riders.join() === memberId, "港の船に乗って来るのは人だけで、ボットは乗らない", snapshot.voyage);
  let previous = snapshot.serverNow;
  for (const bot of bots) {
    const { alarm } = await readState();
    check(alarm !== null && Math.abs(alarm - previous - 15_000) < 1000, "次の alarm は 15 秒後");
    const { motion, map } = await peer.next("moved", m => m.memberId === bot.memberId, 20_000);
    last.set(bot.memberId, motion);
    previous = motion.startedAt;
    check(await peer.ping(), "町との接続が続いている");
    check(map === OUTDOOR.id && motion.path.length > 1 && motion.path.every((tile, i, path) => {
      const prev = path[i - 1];
      return OUTDOOR.walkable(tile) && (!prev || Math.abs(prev.x - tile.x) + Math.abs(prev.y - tile.y) === 1);
    }), bot.name + "が壁を通らずに歩く");
  }
  const spoke = () => peer.has(m => (m.t === "said" || m.t === "stamped") && ids.has(m.memberId));
  const deadline = Date.now() + 50_000;
  while (!spoke() && Date.now() < deadline) await sleep(100);
  check(spoke(), "ボットが話す");
  peer.send({ t: "history" });
  check((await peer.next("history")).visitors.length === 0, "履歴に残らない");
  check(!peer.has(m => m.t === "grew"), "鐘楼が育たない");
  check(localD1("SELECT id FROM activities WHERE member_id LIKE 'bot:%'")[0]?.length === 0, "活動に残らない");
  // 次の散歩までに全員が歩き終わるのを待つ。
  for (;;) {
    while (peer.has(m => m.t === "moved")) {
      const moved = await peer.next("moved");
      last.set(moved.memberId, moved.motion);
    }
    const wait = Math.max(...Array.from(last.values(), walkEndsAt)) - Date.now();
    if (wait <= 0) break;
    await sleep(wait + 100);
  }
} finally {
  await peer.close();
}

// 最後の人が切断したあとの left は、送り手の町で確かめる。
const state = await readState();
check(state.left.length === 3 && state.left.every(id => ids.has(id)), "ボット全員の left を送った");
check(state.bots === 0 && state.alarm === null, "町が空になり、見回りも散歩も止まった");
check(state.positions.length === 1 && state.positions[0]?.member_id === memberId, "人の位置の表には人だけが残る");

const again = await Peer.connect(base, "旅人", memberId, { town });
try {
  const bots = (await again.next("snapshot")).members.filter(p => p.bot);
  check(bots.length === 3 && bots.every(p => {
    const tile = last.get(p.memberId)?.path.at(-1);
    const [start] = p.motion.path;
    return p.motion.path.length === 1 && tile?.x === start.x && tile.y === start.y;
  }), "入り直すと全員が消えたマスに立っている");
} finally {
  await again.close();
}

async function readState() {
  const response = await fetch(base.replace(/^ws/, "http") + "/ws?check-bots", {
    headers: { Cookie: `${SESSION_COOKIE}=${session}; ${DEV_TOWN_COOKIE}=${town}` },
  });
  return await response.json() as {
    left: string[]; bots: number; alarm: number | null; positions: { member_id: string }[];
  };
}
