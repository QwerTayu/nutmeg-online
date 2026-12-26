import { isDeepStrictEqual } from "node:util";
import type { Motion, Path, Presence, Tile, TownMap } from "@nutmeg/shared";
import { findPath } from "../client/src/path.ts";
import { positionAt, snap, pathLength } from "../shared/src/motion.ts";
import { OUTBOUND_MS, VOYAGE_MS } from "../shared/src/voyage.ts";
import { freshMemberId, freshTown } from "./dev-session.ts";
import { Peer, check, sleep } from "./peer.ts";
import { OUTDOOR } from "./town.ts";

const BASE_URL = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
// 付け替えの上限は 1 マス（250 ms）。
const TURN_LAG_MS = 200;
const CONTINUITY_TILES = 0.05;
// 同じ ID でほかの画面がつないだとき、サーバーが古い socket を閉じるコード。
const CLOSE_REPLACED = 4000;
// 手元の wrangler dev は、サーバーから閉じた socket の TCP を切らない。Node の WebSocket は、Close に返事をしてから
// 約 10 秒待って自分で切り、close を出す（測った）。
const REPLACED_CLOSE_TIMEOUT_MS = 15_000;

function find(members: readonly Presence[], memberId: string): Presence | undefined {
  return members.find((member) => member.memberId === memberId);
}

function copies(members: readonly Presence[], memberId: string): number {
  return members.filter((member) => member.memberId === memberId).length;
}

function walkDuration(motion: Motion): number {
  return (pathLength(motion.path) / motion.speed) * 1000;
}

// from〜to の間で、2 つの motion の位置がいちばん近づいたときの距離（マス）。
function closestGap(a: Motion, b: Motion, from: number, to: number): number {
  let gap = Number.POSITIVE_INFINITY;
  for (let t = from; t <= to; t += 0.1) {
    const p = positionAt(a, t);
    const q = positionAt(b, t);
    gap = Math.min(gap, Math.hypot(p.x - q.x, p.y - q.y));
  }
  return gap;
}

// A が歩き回る 10×6 マス（曲がる時刻が 1 マスずれても収まる広さ）が、全部歩けるマスになる向き。なければ null。
function roomToWalk(map: TownMap, start: Tile): { dx: number; dy: number } | null {
  for (const dy of [-1, 1]) {
    for (const dx of [1, -1]) {
      const area = Array.from({ length: 60 }, (_, i) => ({ x: start.x + dx * (i % 10), y: start.y + dy * Math.floor(i / 10) }));
      if (area.every(map.walkable)) return { dx, dy };
    }
  }
  return null;
}

// 出発点の船着場は、幅 2 マスの桟橋で、10×6 マスが空いていない。
// そのときは、確かめる前に、A を空いているいちばん近いマスまで歩かせ、A と B に届く moved を読んでおく。
async function standWithRoom(a: Peer, b: Peer, from: Tile): Promise<Tile> {
  if (roomToWalk(OUTDOOR, from) !== null) return from;
  const tiles = Array.from({ length: OUTDOOR.width * OUTDOOR.height }, (_, i) => ({ x: i % OUTDOOR.width, y: Math.floor(i / OUTDOOR.width) }));
  const distance = (tile: Tile) => Math.abs(tile.x - from.x) + Math.abs(tile.y - from.y);
  for (const tile of tiles.sort((p, q) => distance(p) - distance(q))) {
    if (roomToWalk(OUTDOOR, tile) === null) continue;
    const path = findPath(OUTDOOR, from, tile);
    if (path === null) continue;
    a.send({ t: "move", map: OUTDOOR.id, path });
    await a.next("moved");
    await sleep(walkDuration((await b.next("moved")).motion) + 100);
    return tile;
  }
  throw new Error(`A の立つマス ${from.x},${from.y} から行けるところに、歩き回れる 10×6 マスがない`);
}

// start からまっすぐ歩いて、初めの歩けないマスを通り抜ける道。4 つの向きのうち、いちばん短いもの。
function pathThroughWall(map: TownMap, start: Tile): Path {
  const inside = (t: Tile) => t.x >= 0 && t.y >= 0 && t.x < map.width && t.y < map.height;
  const paths: Path[] = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const rest: Tile[] = [];
    let tile = { x: start.x + dx, y: start.y + dy };
    for (; map.walkable(tile); tile = { x: tile.x + dx, y: tile.y + dy }) rest.push(tile);
    if (!inside(tile)) continue;
    const beyond = { x: tile.x + dx, y: tile.y + dy };
    paths.push([start, ...rest, tile, ...(inside(beyond) ? [beyond] : [])]);
  }
  const [shortest] = paths.sort((p, q) => p.length - q.length);
  if (shortest === undefined) throw new Error(`${start.x},${start.y} からまっすぐ行ける壁がない`);
  return shortest;
}

async function main(): Promise<void> {
  // 仮のメンバーの ID。走らせるたびに新しくし、2 人とも出発点の近くから始める。
  // 手元の町に pnpm dev:bots のボットがいると、その moved・joined・left が混ざるので、新しい町（dev-session.ts の freshTown）で確かめる。
  const town = freshTown();
  const aId = freshMemberId();
  const bId = freshMemberId();

  const a = await Peer.connect(BASE_URL, "テスト A", aId, { town });
  const aSnapshot = await a.next("snapshot");
  const aSelf = find(aSnapshot.members, aSnapshot.you);
  check(
    aSelf !== undefined && aSnapshot.you === aId && aSelf.name === "テスト A",
    "A の snapshot に、Cookie の ID と名前で A 自身がいる",
    aSnapshot,
  );
  // 同じ機械の上なので、snapshot の serverNow は届いた時刻とほぼ同じはず。古い時刻だと、画面の時計が遅れ、歩いている途中のタップで丸が前に跳んでから戻る。
  check(Math.abs(a.clockOffset) < 50, `snapshot の serverNow が、送った時刻になっている（ずれ ${a.clockOffset} ms）`, aSnapshot);

  const b = await Peer.connect(BASE_URL, "テスト B", bId, { town });
  const bSnapshot = await b.next("snapshot");
  const bSelf = find(bSnapshot.members, bSnapshot.you);
  check(bSelf?.name === "テスト B", "B の snapshot に B 自身がいる", bSnapshot);
  check(
    isDeepStrictEqual(find(bSnapshot.members, aSnapshot.you)?.motion, aSelf.motion),
    "B の snapshot に、A が同じ motion でいる",
  );
  const bJoined = await a.next("joined");
  check(bJoined.presence.memberId === bSnapshot.you, "A に B の joined が届く", bJoined);

  const start = await standWithRoom(a, b, aSelf.motion.path[0]);
  const room = roomToWalk(OUTDOOR, start);
  if (room === null) throw new Error("歩き回れる 10×6 マスに立てなかった");
  const { dx, dy } = room;
  const walk: Path = [start, ...[1, 2, 3].map((step) => ({ x: start.x + dx * step, y: start.y }))];
  a.send({ t: "move", map: OUTDOOR.id, path: walk });
  const movedAtA = await a.next("moved");
  const movedAtB = await b.next("moved");
  check(movedAtB.memberId === aSnapshot.you, "A の move が B に moved で届く", movedAtB);
  check(isDeepStrictEqual(movedAtB.motion.path, walk), "B に届いた道が、A が送った道と同じ", movedAtB.motion.path);
  check(
    movedAtA.motion.startedAt === movedAtB.motion.startedAt,
    "A と B に届いた startedAt が同じ",
    [movedAtA.motion.startedAt, movedAtB.motion.startedAt],
  );

  await sleep(walkDuration(movedAtB.motion) + 100);
  const end = walk.at(-1) ?? start;
  const throughWall = pathThroughWall(OUTDOOR, end);
  a.send({ t: "move", map: OUTDOOR.id, path: throughWall });
  a.send({ t: "move", map: OUTDOOR.id, path: [end] });
  const afterWall = await b.next("moved");
  check(
    isDeepStrictEqual(afterWall.motion.path, [end]),
    "壁を通り抜ける move は流れず、B に次に届く moved はそのあとの正しい move",
    { throughWall, received: afterWall.motion.path },
  );
  await a.next("moved");

  const corner: Tile = { x: end.x, y: end.y + dy };
  const step: Path = [end, { x: end.x + dx, y: end.y + dy }, corner];
  a.send({ t: "move", map: OUTDOOR.id, path: step });
  const afterDiagonal = await b.next("moved");
  check(
    isDeepStrictEqual(afterDiagonal.motion.path, step),
    "斜めの区間を含む道が B に届く",
    afterDiagonal.motion.path,
  );
  await a.next("moved");

  await sleep(walkDuration(afterDiagonal.motion) + 100);
  const straight: Path = [corner, ...[1, 2, 3, 4, 5].map((n) => ({ x: corner.x + dx * n, y: corner.y }))];
  a.send({ t: "move", map: OUTDOOR.id, path: straight });
  const straightMotion = (await a.next("moved")).motion;
  await b.next("moved");
  // 次のマスに着く手前（1.9 マス）で曲がる。
  await sleep(straightMotion.startedAt + (1.9 / straightMotion.speed) * 1000 - a.serverNow());
  const turnFrom = snap(positionAt(straightMotion, a.serverNow()));
  await sleep(TURN_LAG_MS);
  const sentAt = a.serverNow();
  const turn: Path = [turnFrom, ...[1, 2, 3, 4].map((n) => ({ x: turnFrom.x, y: turnFrom.y + dy * n }))];
  a.send({ t: "move", map: OUTDOOR.id, path: turn });
  const turned = await b.next("moved").catch(() => undefined);
  check(
    turned?.memberId === aSnapshot.you && isDeepStrictEqual(turned.motion.path.at(-1), turn.at(-1)),
    `歩いている途中で曲がる move が ${TURN_LAG_MS} ms 遅れて届いても、B に moved で届く`,
    { turn, turned },
  );
  await a.next("moved");
  // サーバーが受けた時刻は、送ってから届くまでの間にある。前の motion が turnFrom を通ったのは送る前なので、この間には入らない。
  const gap = closestGap(straightMotion, turned.motion, sentAt, a.serverNow() + 50);
  check(
    gap <= CONTINUITY_TILES,
    `曲がった motion は、サーバーが受けた時刻に、前の motion と同じ位置にいる（${CONTINUITY_TILES} マス以内）`,
    { gap, straightMotion, turned: turned.motion },
  );
  const lastMotion = turned.motion;
  const lastTile = lastMotion.path.at(-1) ?? lastMotion.path[0];

  const bClose = await b.close();
  const bLeft = await a.next("left");
  check(bLeft.memberId === bSnapshot.you, "B が閉じると、A に B の left が届く", { bLeft, code: bClose.code });

  const b2 = await Peer.connect(BASE_URL, "テスト B", bId, { town });
  const b2Snapshot = await b2.next("snapshot");
  check(
    isDeepStrictEqual(find(b2Snapshot.members, aSnapshot.you)?.motion, lastMotion),
    "つなぎ直した B の snapshot に、A が最後の moved と同じ motion でいる",
    find(b2Snapshot.members, aSnapshot.you),
  );
  check(b2Snapshot.you === bSnapshot.you, "同じ ID でつなぎ直した B の you は、前と同じ ID", {
    before: bSnapshot.you,
    after: b2Snapshot.you,
  });
  check(copies(b2Snapshot.members, bSnapshot.you) === 1, "つなぎ直した B の snapshot に、B は 1 つだけいる", b2Snapshot);
  check(
    isDeepStrictEqual(find(b2Snapshot.members, bSnapshot.you)?.motion.path, bSelf.motion.path),
    "歩いていない B は、つなぎ直しても初めに立ったマスにいる",
    { before: bSelf.motion.path, after: find(b2Snapshot.members, bSnapshot.you)?.motion.path },
  );
  const b2Joined = await a.next("joined");
  check(b2Joined.presence.memberId === b2Snapshot.you, "A に、つなぎ直した B の joined が届く", b2Joined);

  const aClose = await a.close();
  const aLeft = await b2.next("left");
  check(aLeft.memberId === aSnapshot.you, "A が閉じると、B に A の left が届く", aLeft);
  check(aClose.code === 1000 && aClose.wasClean, "サーバーが Close に返事をし、A がきれいに閉じる", {
    code: aClose.code,
    wasClean: aClose.wasClean,
  });

  // 画面を消して戻ったときと同じく、閉じた A が同じ ID でつなぎ直す。
  const a2 = await Peer.connect(BASE_URL, "テスト A", aId, { town });
  const a2Snapshot = await a2.next("snapshot");
  check(a2Snapshot.you === aSnapshot.you, "同じ ID でつなぎ直した A の you は、前と同じ ID", {
    before: aSnapshot.you,
    after: a2Snapshot.you,
  });
  check(
    isDeepStrictEqual(find(a2Snapshot.members, aSnapshot.you)?.motion.path, [lastTile]),
    "つなぎ直した A は、最後に歩いた道の行き先のマスに立つ",
    { lastTile, a2: find(a2Snapshot.members, aSnapshot.you) },
  );
  const a2Joined = await b2.next("joined");
  check(
    a2Joined.presence.memberId === aSnapshot.you && isDeepStrictEqual(a2Joined.presence.motion.path, [lastTile]),
    "B に、つなぎ直した A の joined が、前と同じ ID と最後のマスで届く",
    a2Joined,
  );

  // 古い socket が開いたまま、同じ ID でもう 1 つつなぐ（スマホが眠って、サーバーが切れたことにまだ気づいていないとき）。
  const a3 = await Peer.connect(BASE_URL, "テスト A", aId, { town });
  const a3Snapshot = await a3.next("snapshot");
  const a2Close = await Promise.race([a2.closed, sleep(REPLACED_CLOSE_TIMEOUT_MS).then(() => undefined)]);
  check(
    a2Close?.code === CLOSE_REPLACED,
    `A が開いたまま同じ ID でつなぐと、古い socket は ${CLOSE_REPLACED} で閉じられる`,
    { code: a2Close?.code, reason: a2Close?.reason },
  );
  check(
    a3Snapshot.you === aSnapshot.you && copies(a3Snapshot.members, aSnapshot.you) === 1,
    "置き換えた A の snapshot に、A は 1 つだけいる",
    a3Snapshot,
  );
  const a3Joined = await b2.next("joined");
  check(a3Joined.presence.memberId === aSnapshot.you, "B に、置き換えた A の joined が届く", a3Joined);
  // 古い socket の Close をサーバーが受けたあとで、B に left が届いていないかを見る。A が 1 マス歩いた moved が B に届くのを区切りにする。
  await sleep(100);
  a3.send({ t: "move", map: OUTDOOR.id, path: [lastTile, { x: lastTile.x + dx, y: lastTile.y }] });
  await b2.next("moved");
  check(
    !b2.has((message) => message.t === "left" && message.memberId === aSnapshot.you),
    "古い socket が閉じても、B に A の left は届かない",
  );
  check(b2.copiesOf("テスト A") === 1, "B の画面に、A の丸は 1 つだけ出ている", b2.copiesOf("テスト A"));

  await a3.close();
  const a3Left = await b2.next("left");
  check(a3Left.memberId === aSnapshot.you, "置き換えた A が閉じると、B に A の left が届く", a3Left);
  await b2.close();
  await voyages();
}

// 初めて来た人を、港の船が迎えに出る。船が出た時刻と乗った人が、本人の snapshot と、ほかの人の joined に、同じ値で届く。
async function voyages(): Promise<void> {
  const town = freshTown();
  // 町につなぎ、snapshot と、先に来た人たちに届いた joined を読む。
  const enter = async (name: string, others: readonly Peer[], id = freshMemberId()) => {
    const peer = await Peer.connect(BASE_URL, name, id, { town });
    const snapshot = await peer.next("snapshot");
    const joined = await Promise.all(others.map((other) => other.next("joined", (m) => m.presence.memberId === id)));
    return { peer, id, snapshot, voyages: [snapshot, ...joined].map(({ voyage }) => voyage) };
  };
  const a = await enter("テスト A", []);
  const first = a.snapshot.voyage;
  check(a.snapshot.byShip && first !== undefined && isDeepStrictEqual(first.riders, [a.id]), "初めて来た A を迎えに、船が出る", a.snapshot);
  check(first.sailedAt <= a.snapshot.serverNow && a.snapshot.serverNow - first.sailedAt < 100, "船が出たのは、A がつないだ時刻", { first, serverNow: a.snapshot.serverNow });
  await sleep(first.sailedAt + VOYAGE_MS - a.peer.serverNow() + 50);

  const b = await enter("テスト B", [a.peer]);
  const second = b.snapshot.voyage;
  check(second !== undefined && second.sailedAt >= first.sailedAt + VOYAGE_MS && isDeepStrictEqual(second.riders, [b.id]), "船が戻って泊まってから来た B には、次の船が出る", { first, second });
  check(b.voyages.every((voyage) => isDeepStrictEqual(voyage, second)), "A に届く船の時刻と乗った人は、B の snapshot と同じ", b.voyages);
  const c = await enter("テスト C", [a.peer, b.peer]);
  check(c.voyages.every((voyage) => isDeepStrictEqual(voyage, { sailedAt: second.sailedAt, riders: [b.id, c.id] })), "続けて来た C は、B と同じ船に乗る", c.voyages);

  await sleep(second.sailedAt + OUTBOUND_MS - a.peer.serverNow() + 50);
  const d = await enter("テスト D", [a.peer, b.peer, c.peer]);
  check(d.snapshot.byShip && d.voyages.every((voyage) => voyage === undefined), "船が戻り始めてから来た D は、その船に乗らない", d.voyages);
  await c.peer.close();
  const c2 = await enter("テスト C", [a.peer], c.id);
  check(!c2.snapshot.byShip && c2.voyages.every((voyage) => voyage === undefined), "船の上でつなぎ直した C は、もう船着場にいる", c2.voyages);
  await Promise.all([a, b, c2, d].map(({ peer }) => peer.close()));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
