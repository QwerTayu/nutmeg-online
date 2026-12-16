import { CLOSE_REPLACED, type ClientMessage, type MemberId, PING, PONG, type Presence, type ServerMessage } from "@nutmeg/shared";
import { Heartbeat } from "./heartbeat";

export type ConnectionStatus = "connecting" | "open" | "closed" | "replaced";

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 10_000;

export class TownConnection {
  readonly members = new Map<MemberId, Presence>();
  you: MemberId | null = null;
  private clockOffset = 0;
  private socket: WebSocket | null = null;
  private status: ConnectionStatus = "connecting";
  private retryMs = FIRST_RETRY_MS;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  // 見えている間だけ ping を送る。pong が来なければ、黙って死んだ接続として捨て、つなぎ直す。
  private readonly heartbeat = new Heartbeat(
    () => this.socket?.send(PING),
    () => this.abandon(),
  );
  private readonly onStatus: (status: ConnectionStatus) => void;

  constructor(onStatus: (status: ConnectionStatus) => void) {
    this.onStatus = onStatus;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") this.heartbeat.stop();
      else if (this.status === "open") this.heartbeat.start();
      else if (this.status === "closed") this.connect();
    });
    // 確かめるスクリプト（scripts/check-rejoin.ts）が、pong が来なかったときと同じく接続を捨てさせる。開発中だけ置く。
    if (import.meta.env.DEV) Object.assign(window, { dropSocket: () => this.abandon() });
    this.connect();
  }

  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private setStatus(next: ConnectionStatus): void {
    this.status = next;
    this.onStatus(next);
  }

  private connect(): void {
    clearTimeout(this.retryTimer);
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    // ブラウザは、同じオリジンのログインの Cookie を付けて握手する。サーバーは、その Cookie から本人を読む。
    const socket = new WebSocket(`${scheme}://${location.host}/ws`);
    this.socket = socket;
    this.setStatus("connecting");
    socket.addEventListener("open", () => {
      this.retryMs = FIRST_RETRY_MS;
      this.setStatus("open");
      if (document.visibilityState === "visible") this.heartbeat.start();
    });
    socket.addEventListener("message", (event) => {
      // pong は JSON の外の、ただの文字列。
      if (event.data === PONG) this.heartbeat.pong();
      else this.receive(JSON.parse(String(event.data)));
    });
    socket.addEventListener("close", (event) => this.lost(socket, event.code === CLOSE_REPLACED ? "replaced" : "closed"));
  }

  // pong が来ない接続を捨てる。黙って死んだ接続の close は、いつ届くか分からないので待たない。
  private abandon(): void {
    const socket = this.socket;
    if (socket === null) return;
    socket.close();
    this.lost(socket, "closed");
  }

  private lost(socket: WebSocket, next: "closed" | "replaced"): void {
    if (this.socket !== socket) return;
    this.socket = null;
    this.heartbeat.stop();
    this.setStatus(next);
    // 同じ ID でほかの画面がつないだ（replaced）。つなぎ直すと画面どうしで取り合うので、読み直すまでつながない。
    if (next === "replaced") return;
    if (document.visibilityState === "visible") this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case "snapshot":
        this.clockOffset = message.serverNow - Date.now();
        this.you = message.you;
        this.members.clear();
        for (const presence of message.members) this.members.set(presence.memberId, presence);
        return;
      case "joined":
        this.members.set(message.presence.memberId, message.presence);
        return;
      case "left":
        this.members.delete(message.memberId);
        return;
      case "moved": {
        const presence = this.members.get(message.memberId);
        if (presence) this.members.set(message.memberId, { ...presence, motion: message.motion });
        return;
      }
      case "said":
      case "stamped":
        return;
      default: {
        const unhandled: never = message;
        return unhandled;
      }
    }
  }
}
