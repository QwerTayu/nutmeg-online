import type { ClientMessage, Motion, Placed, Presence, ServerMessage } from "@nutmeg/shared";
import { PING, PING_INTERVAL_MS, PONG } from "../shared/src/heartbeat.ts";
import { settle } from "../shared/src/motion.ts";
import { DEV_TOWN_COOKIE, SESSION_COOKIE, signedSession } from "./dev-session.ts";
import { TOWN } from "./town.ts";

const TIMEOUT_MS = 3000;

export type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

// 過ぎた時刻までの待ち（負の ms）は、待たない。
export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

// promise が ms 以内に決まればその値を、決まらなければ undefined を返す。
// sleep と競わせると、決まったあとも sleep のタイマーが残り、node がそれまで終わらない。
export async function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function check(condition: boolean, label: string, detail?: unknown): asserts condition {
  if (!condition) throw new Error(`NG  ${label}${detail === undefined ? "" : `\n    ${JSON.stringify(detail)}`}`);
  console.log(`ok  ${label}`);
}

// 確かめるスクリプトが、仮のメンバーとして町につなぐ WebSocket。
export class Peer {
  private readonly inbox: ServerMessage[] = [];
  // 画面（client/src/connection.ts）と同じく、memberId ごとに今いる人を持つ。
  private readonly view = new Map<string, Presence>();
  private readonly label: string;
  private readonly ws: WebSocket;
  clockOffset = 0;
  private pongs = 0;
  readonly closed: Promise<CloseEvent>;

  private constructor(label: string, ws: WebSocket) {
    this.label = label;
    this.ws = ws;
    this.closed = new Promise((resolve) => ws.addEventListener("close", resolve, { once: true }));
    ws.addEventListener("message", (event) => {
      // pong は JSON の外の、ただの文字列。
      if (event.data === PONG) {
        this.pongs += 1;
        return;
      }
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

  get readyState(): number {
    return this.ws.readyState;
  }

  // 画面と同じく、ログインの Cookie を付けてつなぐ。Cookie は手元の SESSION_SECRET で、仮のメンバーとして作る。
  // town を渡すと、手元の wrangler dev でだけ、その町につなぐ（dev-session.ts の DEV_TOWN_COOKIE）。
  static async connect(baseUrl: string, label: string, memberId: string, { town }: { town?: string } = {}): Promise<Peer> {
    const session = `${SESSION_COOKIE}=${signedSession({ memberId, login: `test-${memberId}`, name: label })}`;
    const cookie = town === undefined ? session : `${session}; ${DEV_TOWN_COOKIE}=${town}`;
    const ws = new WebSocket(`${baseUrl}/ws`, { headers: { Cookie: cookie } });
    const peer = new Peer(label, ws);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener("error", () => reject(new Error(`${label}: ${baseUrl} につなげない`)), { once: true });
    });
    return peer;
  }

  // まだ読んでいない t のメッセージ（matches を渡せば、それに合うもの）のうち、最初の 1 つ。
  async next<T extends ServerMessage["t"]>(
    t: T,
    matches: (message: MessageOf<T>) => boolean = () => true,
    timeoutMs = TIMEOUT_MS,
  ): Promise<MessageOf<T>> {
    const isWanted = (message: ServerMessage): message is MessageOf<T> => message.t === t && matches(message as MessageOf<T>);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.inbox.findIndex(isWanted);
      const message = this.inbox[index];
      if (message !== undefined && isWanted(message)) {
        this.inbox.splice(index, 1);
        return message;
      }
      if (Date.now() > deadline) throw new Error(`${this.label} に ${t} が ${timeoutMs}ms 以内に届かない`);
      await sleep(20);
    }
  }

  // 画面に出ている、その人の motion。
  motionOf(memberId: string): Motion | undefined {
    return this.view.get(memberId)?.motion;
  }

  // 今の時刻に、その人がいるマップと motion。扉まで歩き終えていれば、扉の向こう（画面と同じ settle）。
  placeOf(memberId: string): Placed | undefined {
    const presence = this.view.get(memberId);
    return presence && settle(TOWN, presence, this.serverNow());
  }

  // ping を送り、timeoutMs 以内に pong が返ったか。
  async ping(timeoutMs = TIMEOUT_MS): Promise<boolean> {
    const before = this.pongs;
    this.ws.send(PING);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.pongs > before) return true;
      await sleep(20);
    }
    return false;
  }

  // 画面と同じ間隔で ping を送り続け、サーバーの見回りに外されないようにする。1 分より長くいさせる人に使う。
  stay(): this {
    const timer = setInterval(() => this.ws.send(PING), PING_INTERVAL_MS).unref();
    void this.closed.then(() => clearInterval(timer));
    return this;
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

  // 型に合わないメッセージ（一覧にないスタンプなど）を、そのまま送る。サーバーが断るかを確かめるのに使う。
  sendRaw(data: string): void {
    this.ws.send(data);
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
      case "moved": {
        const presence = this.view.get(message.memberId);
        if (presence) this.view.set(message.memberId, { ...presence, map: message.map, motion: message.motion });
        return;
      }
      default:
        return;
    }
  }
}
