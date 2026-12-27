import { randomInt } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Motion, Path, Presence, Tile } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { positionAt, routePoint, tileOf, distance, walkEndsAt } from "../shared/src/motion.ts";
import { freshMemberId } from "./dev-session.ts";
import { Peer, check, sleep, within } from "./peer.ts";
import { OUTDOOR } from "./town.ts";

// 段階 2 の終わりの条件「3 台で歩き回っても、どの画面でも同じところに止まる。アプリを切り替えて戻っても、ずれない」を確かめる。

const BASE_URL = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
// くじの種。落ちたときに出る種を WALK_SEED に入れると、同じ行き先と待ち時間を選び直す（届く時刻のずれまでは同じにならない）。
const SEED = Number(process.env.WALK_SEED ?? randomInt(2 ** 31));
const MOVES = 6;
// 道を作ってからサーバーに届くまでの遅れ。check-sync の曲がり角と同じく、付け替えの上限 1 マスに収まるようにする。
const MAX_LAG_MS = 200;
// 1 回に歩く歩数。長いと、確かめるのに時間がかかる。
const MIN_STEPS = 2;
const MAX_STEPS = 12;
// 手元の wrangler dev は、サーバーから閉じた socket の TCP を切らないので、Node の WebSocket は約 10 秒たってから close を出す（check-sync）。
const REPLACED_CLOSE_TIMEOUT_MS = 15_000;

type Walker = { readonly label: string; readonly id: string; readonly peer: Peer; readonly random: () => number };
// 送った道と、サーバーが流した自分の moved（届かなければ undefined）。
type Move = { readonly sent: Path; readonly midWalk: boolean; readonly motion: Motion | undefined };

// 種から決まるくじ（mulberry32）。
function lottery(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lastTile(path: Path): Tile {
  return path.at(-1) ?? path[0];
}

function find(members: readonly Presence[], memberId: string): Presence | undefined {
  return members.find((member) => member.memberId === memberId);
}

// from から MIN_STEPS〜MAX_STEPS 歩で行ける、くじで選んだマスまでの道。画面と同じ道探し（client/src/path.ts）で作る。
// 扉のマスで止まると建物の中に入るので、扉は行き先にしない（扉をくぐるのは check:harbor で確かめる）。
function randomWalk(random: () => number, from: Tile): Path {
  for (;;) {
    const to = { x: Math.floor(random() * OUTDOOR.width), y: Math.floor(random() * OUTDOOR.height) };
    if (OUTDOOR.doors.some((door) => door.tile.x === to.x && door.tile.y === to.y)) continue;
    const path = findPath(OUTDOOR, from, to);
    if (path !== null && path.length - 1 >= MIN_STEPS && path.length - 1 <= MAX_STEPS) return path;
  }
}

// 画面でタップしたときと同じく、自分の丸が向かっているマスから道を作り、0〜MAX_LAG_MS 遅れて送る。
async function move(walker: Walker): Promise<Move> {
  const { peer, id, random } = walker;
  const current = peer.motionOf(id);
  if (current === undefined) throw new Error(`${walker.label} の画面に、自分の丸がいない`);
  const now = peer.serverNow();
  const start = routePoint(OUTDOOR, current, now);
  const route = randomWalk(random, tileOf(start));
  const sent: Path = distance(start, route[0]) ? [start, ...route] : route;
  await sleep(random() * MAX_LAG_MS);
  peer.send({ t: "move", map: OUTDOOR.id, path: sent });
  const moved = await peer.next("moved", (message) => message.memberId === id).catch(() => undefined);
  return { sent, midWalk: now < walkEndsAt(current), motion: moved?.motion };
}

// MOVES 回歩く。偶数回目のあとは歩いている途中で次を送り、奇数回目のあとは止まるまで待つ。
async function wander(walker: Walker): Promise<Move[]> {
  const moves: Move[] = [];
  for (let i = 0; i < MOVES; i++) {
    const done = await move(walker);
    moves.push(done);
    if (done.motion === undefined) return moves;
    const left = walkEndsAt(done.motion) - walker.peer.serverNow();
    await sleep(i % 2 === 0 ? left * (0.2 + 0.5 * walker.random()) : left + walker.random() * 300);
  }
  return moves;
}

// 画面に出ている人のうち、確かめる人たちの motion。
function viewOf(peer: Peer, ids: readonly string[]): (Motion | undefined)[] {
  return ids.map((id) => peer.motionOf(id));
}

async function untilAllStop(peers: readonly Peer[], ids: readonly string[]): Promise<void> {
  const [first] = peers;
  if (first === undefined) return;
  const ends = peers.flatMap((peer) => viewOf(peer, ids).map((motion) => (motion ? walkEndsAt(motion) : 0)));
  await sleep(Math.max(0, ...ends) - first.serverNow() + 200);
}

async function connect(label: string, id: string, random: () => number): Promise<Walker> {
  const peer = await Peer.connect(BASE_URL, label, id);
  await peer.next("snapshot");
  return { label, id, peer, random };
}

async function main(): Promise<void> {
  console.log(`くじの種 WALK_SEED=${SEED}`);
  const random = lottery(SEED);
  const labels = ["テスト A", "テスト B", "テスト C"];
  const walkers: Walker[] = [];
  for (const [i, label] of labels.entries()) walkers.push(await connect(label, freshMemberId(), lottery(SEED + i + 1)));
  const [a, b, c] = walkers;
  if (a === undefined || b === undefined || c === undefined) throw new Error("3 人につなげない");
  const ids = walkers.map((walker) => walker.id);
  const others = [a.peer, b.peer];

  check(await a.peer.ping(), "ping を送ると、サーバーから pong が返る");
  for (const walker of walkers) {
    for (const id of ids) {
      if (walker.peer.motionOf(id) === undefined) await walker.peer.next("joined", (message) => message.presence.memberId === id);
    }
  }
  check(
    walkers.every((walker) => viewOf(walker.peer, ids).every((motion) => motion !== undefined)),
    "3 人とも、3 つの画面に出ている",
  );

  const moves = await Promise.all(walkers.map(wander));
  const accepted = (done: Move) => done.motion !== undefined && isDeepStrictEqual(lastTile(done.motion.path), lastTile(done.sent));
  const refused = moves.flatMap((list, i) => list.filter((done) => !accepted(done)).map((done) => ({ who: labels[i], sent: done.sent })));
  const midWalk = moves.map((list) => list.filter((done) => done.midWalk).length);
  check(
    refused.length === 0 && moves.every((list) => list.length === MOVES),
    `3 人が ${MOVES} 回ずつ、0〜${MAX_LAG_MS} ms 遅れて送った道は、どれも受け付けられ、行き先がそのまま流れる`,
    refused,
  );
  check(midWalk.every((n) => n > 0), "歩いている途中で送った道も、受け付けられる（3 人とも 1 回以上）", midWalk);

  await untilAllStop(walkers.map((walker) => walker.peer), ids);
  const views = walkers.map((walker) => viewOf(walker.peer, ids));
  check(
    views.every((view) => isDeepStrictEqual(view, views[0])),
    "歩き回ったあと、3 つの画面で、3 人の motion（道・歩き始めた時刻・速さ）がそれぞれ同じ",
    views,
  );
  const targets = moves.map((list) => lastTile(list.at(-1)?.sent ?? [{ x: -1, y: -1 }]));
  const stops = walkers.map((walker) =>
    viewOf(walker.peer, ids).map((motion) => (motion ? positionAt(motion, walker.peer.serverNow()) : undefined)),
  );
  check(
    stops.every((stop) => isDeepStrictEqual(stop, targets)),
    "どの画面でも、3 人はそれぞれ最後に送った行き先のマスに止まっている",
    { targets, stops },
  );

  const d = await Peer.connect(BASE_URL, "テスト D", freshMemberId());
  const { members } = await d.next("snapshot");
  const fresh = ids.map((id) => find(members, id)?.motion);
  check(
    isDeepStrictEqual(fresh, views[0]),
    "あとから入った 4 人目の snapshot（サーバーの今）でも、3 人の motion は 3 つの画面と同じ",
    { fresh, view: views[0] },
  );
  await d.close();

  // アプリを切り替えて戻ったスマホのように、C が歩いている途中で切れて、つなぎ直す。A と B も歩いている。
  await Promise.all([move(a), move(b)]);
  const cWalk = await move(c);
  if (cWalk.motion === undefined) throw new Error("C の道が受け付けられない");
  await sleep((walkEndsAt(cWalk.motion) - c.peer.serverNow()) * 0.4);
  const cutAt = c.peer.serverNow();
  await c.peer.close();
  for (const peer of others) await peer.next("left", (message) => message.memberId === c.id);
  const c2 = await connect("テスト C", c.id, random);
  for (const peer of others) await peer.next("joined", (message) => message.presence.memberId === c.id);
  const back = viewOf(c2.peer, ids);
  check(cutAt < walkEndsAt(cWalk.motion), "C は、歩いている途中で切れた", { cutAt, end: walkEndsAt(cWalk.motion) });
  check(
    others.every((peer) => isDeepStrictEqual(viewOf(peer, ids), back)),
    "切れてつなぎ直した C の snapshot の 3 人の motion は、A と B の画面と同じ",
    { back, a: viewOf(a.peer, ids), b: viewOf(b.peer, ids) },
  );
  check(
    isDeepStrictEqual(c2.peer.motionOf(c.id)?.path, [lastTile(cWalk.motion.path)]),
    "つなぎ直した C は、どの画面でも、途中だった道の行き先のマスに立つ",
    { walk: cWalk.motion.path, back: c2.peer.motionOf(c.id) },
  );

  // 黙って死んだ socket を残したまま、同じ ID でつなぎ直す（画面を消して戻ったスマホで、前の socket の close がサーバーに届いていないとき）。
  await Promise.all([move(a), move(b)]);
  const c2Walk = await move(c2);
  if (c2Walk.motion === undefined) throw new Error("つなぎ直した C の道が受け付けられない");
  await sleep((walkEndsAt(c2Walk.motion) - c2.peer.serverNow()) * 0.4);
  const c3 = await connect("テスト C", c.id, random);
  for (const peer of others) await peer.next("joined", (message) => message.presence.memberId === c.id);
  const replaced = viewOf(c3.peer, ids);
  check(
    others.every((peer) => isDeepStrictEqual(viewOf(peer, ids), replaced)),
    "歩いている途中で、前の socket を開いたままつなぎ直した C の snapshot の 3 人の motion も、A と B の画面と同じ",
    { replaced, a: viewOf(a.peer, ids), b: viewOf(b.peer, ids) },
  );
  check(
    isDeepStrictEqual(c3.peer.motionOf(c.id)?.path, [lastTile(c2Walk.motion.path)]),
    "前の socket を置き換えた C は、途中だった道の行き先のマスに立つ",
    { walk: c2Walk.motion.path, back: c3.peer.motionOf(c.id) },
  );
  // 前の socket の Close をサーバーが受けたあとで、left が届いていないかを見る。
  await within(c2.peer.closed, REPLACED_CLOSE_TIMEOUT_MS);
  await sleep(100);
  check(
    others.every((peer) => !peer.has((message) => message.t === "left" && message.memberId === c.id)),
    "置き換えたときは、前の socket が閉じても、A にも B にも C の left が届かない",
  );
  await Promise.all([a.peer.close(), b.peer.close(), c3.peer.close()]);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
