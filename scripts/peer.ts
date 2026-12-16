import type { ClientMessage, Presence, ServerMessage } from "@nutmeg/shared";
import { SESSION_COOKIE, signedSession } from "./dev-session.ts";

const TIMEOUT_MS = 3000;

export type MessageOf<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

  // 画面と同じく、ログインの Cookie を付けてつなぐ。Cookie は手元の SESSION_SECRET で、仮のメンバーとして作る。
  static async connect(baseUrl: string, label: string, memberId: string): Promise<Peer> {
    const cookie = `${SESSION_COOKIE}=${signedSession({ memberId, login: `test-${memberId}`, name: label })}`;
    const ws = new WebSocket(`${baseUrl}/ws`, { headers: { Cookie: cookie } });
    const peer = new Peer(label, ws);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener("error", () => reject(new Error(`${label}: ${baseUrl} につなげない`)), { once: true });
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
