import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { isDeepStrictEqual } from "node:util";
import type { ClientMessage, Motion, Path, Presence, ServerMessage, Tile, TownMap } from "@nutmeg/shared";
import { positionAt, tileAhead } from "../shared/src/motion.ts";
import { parseTownMap } from "../shared/src/town-map.ts";

const BASE_URL = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
const TOWN = parseTownMap(JSON.parse(readFileSync(new URL("../assets/maps/town.json", import.meta.url), "utf8")));
const TIMEOUT_MS = 3000;
// 道の始まりを今の位置から 1 マス以内で確かめる作りでは、4 マス/秒で約 250 ms より遅れて届いた曲がり角が捨てられた。
const TURN_LAG_MS = 300;
const CONTINUITY_TILES = 0.05;
// 同じ ID でほかの画面がつないだとき、サーバーが古い socket を閉じるコード。
const CLOSE_REPLACED = 4000;
// 手元の wrangler dev は、サーバーから閉じた socket の TCP を切らない。Node の WebSocket は、Close に返事をしてから
// 約 10 秒待って自分で切り、close を出す（測った）。
const REPLACED_CLOSE_TIMEOUT_MS = 15_000;

type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Peer {
  private readonly inbox: ServerMessage[] = [];
  // 画面（client/src/connection.ts）と同じく、memberId ごとに今いる人を持つ。
  private readonly view = new Map<string, Presence>();
  private readonly label: string;
  private readonly ws: WebSocket;
  private clockOffset = 0;
  readonly closed: Promise<CloseEvent>;

  private constructor(label: string, ws: WebSocket) {
    this.label = label;
    this.ws = ws;
    this.closed = new Promise((resolve) => ws.addEventListener("close", resolve, { once: true }));
    ws.addEventListener("message", (event) => {
      const message: ServerMessage = JSON.parse(String(event.data));
      // 画面と同じく、snapshot が届いたときに時計のずれを取る。
      if (message.t === "snapshot") this.clockOffset = message.serverNow - Date.now();
      this.see(message);
      this.inbox.push(message);
    });
  }

  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  static async connect(label: string, id: string): Promise<Peer> {
    const ws = new WebSocket(`${BASE_URL}/ws?id=${id}&name=${encodeURIComponent(label)}`);
    const peer = new Peer(label, ws);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener("error", () => reject(new Error(`${label}: ${BASE_URL} につなげない`)), { once: true });
    });
    return peer;
  }

  async next<T extends ServerMessage["t"]>(t: T): Promise<MessageOf<T>> {
    const isWanted = (message: ServerMessage): message is MessageOf<T> => message.t === t;
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const index = this.inbox.findIndex(isWanted);
      const message = this.inbox[index];
      if (message !== undefined && isWanted(message)) {
        this.inbox.splice(index, 1);
        return message;
      }
      if (Date.now() > deadline) throw new Error(`${this.label} に ${t} が ${TIMEOUT_MS}ms 以内に届かない`);
      await sleep(20);
    }
  }

  // まだ読んでいないメッセージに、合うものがあるか。
  has(isWanted: (message: ServerMessage) => boolean): boolean {
    return this.inbox.some(isWanted);
  }

  // 画面に、その名前の丸がいくつ出ているか。
  copiesOf(name: string): number {
    return [...this.view.values()].filter((presence) => presence.name === name).length;
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  async close(): Promise<CloseEvent> {
    this.ws.close(1000, "done");
    return this.closed;
  }

  private see(message: ServerMessage): void {
    switch (message.t) {
      case "snapshot":
        this.view.clear();
        for (const presence of message.members) this.view.set(presence.memberId, presence);
        return;
      case "joined":
        this.view.set(message.presence.memberId, message.presence);
        return;
      case "left":
        this.view.delete(message.memberId);
        return;
      default:
        return;
    }
  }
}

function check(condition: boolean, label: string, detail?: unknown): asserts condition {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

function find(members: readonly Presence[], memberId: string): Presence | undefined {
  return members.find((member) => member.memberId === memberId);
}

function copies(members: readonly Presence[], memberId: string): number {
  return members.filter((member) => member.memberId === memberId).length;
}

function walkDuration(motion: Motion): number {
  return ((motion.path.length - 1) / motion.speed) * 1000;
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

// A が歩き回る 10×6 マス（曲がる時刻が 1 マスずれても収まる広さ）が、全部歩けるマスになる向き。
function roomToWalk(map: TownMap, start: Tile): { dx: number; dy: number } {
  for (const dy of [-1, 1]) {
    for (const dx of [1, -1]) {
      const area = Array.from({ length: 60 }, (_, i) => ({ x: start.x + dx * (i % 10), y: start.y + dy * Math.floor(i / 10) }));
      if (area.every(map.walkable)) return { dx, dy };
    }
  }
  throw new Error(`A の立つマス ${start.x},${start.y} のまわりに、歩き回れる 10×6 マスがない`);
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

// WebSocket の API では、断られたときの状態コードが読めない。node:http で握手だけを送って読む。
function handshakeStatus(query: string): Promise<number> {
  const url = new URL(`/ws?${query}`, BASE_URL.replace(/^ws/, "http"));
  const headers = {
    Connection: "Upgrade",
    Upgrade: "websocket",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
  };
  return new Promise((resolve, reject) => {
    const req = request(url, { headers });
    req.on("response", (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    req.on("upgrade", (_response, socket) => {
      socket.destroy();
      resolve(101);
    });
    req.on("error", reject);
    req.end();
  });
}

async function main(): Promise<void> {
  // 画面と同じく、ブラウザが作って保つ ID でつなぐ。走らせるたびに新しくする。
  const aId = randomUUID();
  const bId = randomUUID();

  const a = await Peer.connect("check-a", aId);
  const aSnapshot = await a.next("snapshot");
  const aSelf = find(aSnapshot.members, aSnapshot.you);
  check(aSelf !== undefined && aSelf.name === "check-a", "A の snapshot に A 自身がいる", aSnapshot);

  const b = await Peer.connect("check-b", bId);
  const bSnapshot = await b.next("snapshot");
  const bSelf = find(bSnapshot.members, bSnapshot.you);
  check(bSelf?.name === "check-b", "B の snapshot に B 自身がいる", bSnapshot);
  check(
    isDeepStrictEqual(find(bSnapshot.members, aSnapshot.you)?.motion, aSelf.motion),
    "B の snapshot に、A が同じ motion でいる",
  );
  const bJoined = await a.next("joined");
  check(bJoined.presence.memberId === bSnapshot.you, "A に B の joined が届く", bJoined);

  const start: Tile = aSelf.motion.path[0];
  const { dx, dy } = roomToWalk(TOWN, start);
  const walk: Path = [start, ...[1, 2, 3].map((step) => ({ x: start.x + dx * step, y: start.y }))];
  a.send({ t: "move", path: walk });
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
  const throughWall = pathThroughWall(TOWN, end);
  a.send({ t: "move", path: throughWall });
  a.send({ t: "move", path: [end] });
  const afterWall = await b.next("moved");
  check(
    isDeepStrictEqual(afterWall.motion.path, [end]),
    "壁を通り抜ける move は流れず、B に次に届く moved はそのあとの正しい move",
    { throughWall, received: afterWall.motion.path },
  );
  await a.next("moved");

  a.send({ t: "move", path: [end, { x: end.x + dx, y: end.y + dy }] });
  const corner: Tile = { x: end.x, y: end.y + dy };
  const step: Path = [end, corner];
  a.send({ t: "move", path: step });
  const afterDiagonal = await b.next("moved");
  check(
    isDeepStrictEqual(afterDiagonal.motion.path, step),
    "斜めの move は流れず、B に次に届く moved はそのあとの正しい move",
    afterDiagonal.motion.path,
  );
  await a.next("moved");

  await sleep(walkDuration(afterDiagonal.motion) + 100);
  const straight: Path = [corner, ...[1, 2, 3, 4, 5].map((n) => ({ x: corner.x + dx * n, y: corner.y }))];
  a.send({ t: "move", path: straight });
  const straightMotion = (await a.next("moved")).motion;
  await b.next("moved");
  // 次のマスに着く手前（1.9 マス）で曲がる。送るまでの間に、向かっていたマスを 1 マスより先まで通り過ぎる。
  await sleep(straightMotion.startedAt + (1.9 / straightMotion.speed) * 1000 - a.serverNow());
  const turnFrom = tileAhead(straightMotion, a.serverNow());
  await sleep(TURN_LAG_MS);
  const sentAt = a.serverNow();
  const turn: Path = [turnFrom, ...[1, 2, 3, 4].map((n) => ({ x: turnFrom.x, y: turnFrom.y + dy * n }))];
  a.send({ t: "move", path: turn });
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

  const b2 = await Peer.connect("check-b", bId);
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
  const a2 = await Peer.connect("check-a", aId);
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
  const a3 = await Peer.connect("check-a", aId);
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
  a3.send({ t: "move", path: [lastTile, { x: lastTile.x + dx, y: lastTile.y }] });
  await b2.next("moved");
  check(
    !b2.has((message) => message.t === "left" && message.memberId === aSnapshot.you),
    "古い socket が閉じても、B に A の left は届かない",
  );
  check(b2.copiesOf("check-a") === 1, "B の画面に、A の丸は 1 つだけ出ている", b2.copiesOf("check-a"));

  await a3.close();
  const a3Left = await b2.next("left");
  check(a3Left.memberId === aSnapshot.you, "置き換えた A が閉じると、B に A の left が届く", a3Left);

  for (const [label, query] of [
    ["ID のない", "name=check-x"],
    ["ID が UUID でない", "id=not-a-uuid&name=check-x"],
  ] as const) {
    const status = await handshakeStatus(query);
    check(status === 400, `${label}接続は 400 で断る`, status);
  }
  await b2.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
