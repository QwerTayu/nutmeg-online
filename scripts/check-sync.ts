import { isDeepStrictEqual } from "node:util";
import type { ClientMessage, Motion, Path, Presence, ServerMessage, Tile } from "@nutmeg/shared";
import { positionAt, tileAhead } from "../shared/src/motion.ts";

const BASE_URL = process.env.SYNC_URL ?? "ws://127.0.0.1:8787";
const TIMEOUT_MS = 3000;
// 道の始まりを今の位置から 1 マス以内で確かめる作りでは、4 マス/秒で約 250 ms より遅れて届いた曲がり角が捨てられた。
const TURN_LAG_MS = 300;
const CONTINUITY_TILES = 0.05;

type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Peer {
  private readonly inbox: ServerMessage[] = [];
  private readonly label: string;
  private readonly ws: WebSocket;
  private clockOffset = 0;

  private constructor(label: string, ws: WebSocket) {
    this.label = label;
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const message: ServerMessage = JSON.parse(String(event.data));
      // 画面（client/src/connection.ts）と同じく、snapshot が届いたときに時計のずれを取る。
      if (message.t === "snapshot") this.clockOffset = message.serverNow - Date.now();
      this.inbox.push(message);
    });
  }

  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  static async connect(label: string): Promise<Peer> {
    const ws = new WebSocket(`${BASE_URL}/ws?name=${encodeURIComponent(label)}`);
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

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  async close(): Promise<CloseEvent> {
    const closed = new Promise<CloseEvent>((resolve) => this.ws.addEventListener("close", resolve, { once: true }));
    this.ws.close(1000, "done");
    return closed;
  }
}

function check(condition: boolean, label: string, detail?: unknown): asserts condition {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

function find(members: readonly Presence[], memberId: string): Presence | undefined {
  return members.find((member) => member.memberId === memberId);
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

async function main(): Promise<void> {
  const a = await Peer.connect("check-a");
  const aSnapshot = await a.next("snapshot");
  const aSelf = find(aSnapshot.members, aSnapshot.you);
  check(aSelf !== undefined && aSelf.name === "check-a", "A の snapshot に A 自身がいる", aSnapshot);

  const b = await Peer.connect("check-b");
  const bSnapshot = await b.next("snapshot");
  check(find(bSnapshot.members, bSnapshot.you)?.name === "check-b", "B の snapshot に B 自身がいる", bSnapshot);
  check(
    isDeepStrictEqual(find(bSnapshot.members, aSnapshot.you)?.motion, aSelf.motion),
    "B の snapshot に、A が同じ motion でいる",
  );
  const bJoined = await a.next("joined");
  check(bJoined.presence.memberId === bSnapshot.you, "A に B の joined が届く", bJoined);

  const start: Tile = aSelf.motion.path[0];
  const dx = start.x < 10 ? 1 : -1;
  const dy = start.y < 7 ? 1 : -1;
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

  const bClose = await b.close();
  const bLeft = await a.next("left");
  check(bLeft.memberId === bSnapshot.you, "B が閉じると、A に B の left が届く", { bLeft, code: bClose.code });

  const b2 = await Peer.connect("check-b");
  const b2Snapshot = await b2.next("snapshot");
  check(
    isDeepStrictEqual(find(b2Snapshot.members, aSnapshot.you)?.motion, lastMotion),
    "つなぎ直した B の snapshot に、A が最後の moved と同じ motion でいる",
    find(b2Snapshot.members, aSnapshot.you),
  );
  check(find(b2Snapshot.members, bSnapshot.you) === undefined, "つなぎ直した B の snapshot に、閉じた B はいない");
  const b2Joined = await a.next("joined");
  check(b2Joined.presence.memberId === b2Snapshot.you, "A に、つなぎ直した B の joined が届く", b2Joined);

  const aClose = await a.close();
  const aLeft = await b2.next("left");
  check(aLeft.memberId === aSnapshot.you, "A が閉じると、B に A の left が届く", aLeft);
  check(aClose.code === 1000 && aClose.wasClean, "サーバーが Close に返事をし、A がきれいに閉じる", {
    code: aClose.code,
    wasClean: aClose.wasClean,
  });
  await b2.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
