import { CLOSE_REPLACED, type ClientMessage, type MemberId, type Presence, type ServerMessage } from "@nutmeg/shared";

export type ConnectionStatus = "connecting" | "open" | "closed" | "replaced";

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 10_000;

export class TownConnection {
  readonly members = new Map<MemberId, Presence>();
  you: MemberId | null = null;
  private clockOffset = 0;
  private socket: WebSocket | null = null;
  private retryMs = FIRST_RETRY_MS;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private replaced = false;
  private readonly id: string;
  private readonly name: string;
  private readonly onStatus: (status: ConnectionStatus) => void;

  constructor({ id, name }: { id: string; name: string }, onStatus: (status: ConnectionStatus) => void) {
    this.id = id;
    this.name = name;
    this.onStatus = onStatus;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this.socket === null && !this.replaced) this.connect();
    });
    this.connect();
  }

  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private connect(): void {
    clearTimeout(this.retryTimer);
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/ws?id=${this.id}&name=${encodeURIComponent(this.name)}`);
    this.socket = socket;
    this.onStatus("connecting");
    socket.addEventListener("open", () => {
      this.retryMs = FIRST_RETRY_MS;
      this.onStatus("open");
    });
    socket.addEventListener("message", (event) => this.receive(JSON.parse(String(event.data))));
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      // 同じ ID でほかの画面がつないだ。つなぎ直すと画面どうしで取り合うので、読み直すまでつながない。
      if (event.code === CLOSE_REPLACED) {
        this.replaced = true;
        this.onStatus("replaced");
        return;
      }
      this.onStatus("closed");
      if (document.visibilityState === "visible") this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
    });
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
