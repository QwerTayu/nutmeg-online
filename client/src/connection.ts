import { Speech } from "./speech";
import { Voice } from "./voice";
import {
  TOWN, withBuildings, CLOSE_REPLACED,
  type ClientMessage,
  type Facility, type Workshop,
  type MemberId,
  NEWS_KEPT,
  type NewsItem,
  PING,
  PONG,
  type Presence, type Placed, type Path, type Point,
  type ServerMessage,
  type Visitor,
  facilityAt,
} from "@nutmeg/shared";
import { bestClockSample } from "./clock";
import { Heartbeat } from "./heartbeat";
import { askMe } from "./me";
import { Harbor } from "./voyage";

export type ConnectionStatus = "connecting" | "open" | "closed" | "replaced" | "loggedOut";

export type Said = Extract<ServerMessage, { t: "said" }>;
export type Stamped = Extract<ServerMessage, { t: "stamped" }>;

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 10_000;
// 断られた道を、続けてやり直す回数。通信が遅いままだと、やり直しても断られる。
const MAX_MOVE_RETRIES = 3;

export class TownConnection {
  private voiceTimer?: ReturnType<typeof setInterval>;
  private notice = document.createElement("span");
  voice: Voice | undefined;
  readonly members = new Map<MemberId, Presence>();
  // メンバーごとに、いちばん新しい吹き出しとスタンプ。いつまで出すかは、描くときに at から決める。
  readonly speech = new Speech();
  readonly said = new Map<MemberId, Said>();
  readonly stamped = new Map<MemberId, Stamped>();
  // 広場の設備と、最近の速報（古い順）。変わるたびに、新しい値に置き換える。
  layout = TOWN;
  workshops: Workshop[] = [];
  facility: Facility = facilityAt(0);
  news: readonly NewsItem[] = [];
  you: MemberId | null = null;
  // 港の船。
  readonly harbor = new Harbor();
  private clockOffset = 0;
  private clockSample: ReturnType<typeof bestClockSample> | undefined;
  private clockTimer: ReturnType<typeof setTimeout> | undefined;
  private byShip = false;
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
  private readonly onHeadline: (news: NewsItem) => void;
  private readonly onHistory: (visitors: readonly Visitor[]) => void;

  // onHeadline は、つないでいる間に届いた速報のうち、画面の上にも出すもの（PR のマージと、段が建ったとき）ごとに呼ぶ。
  // snapshot に入っていた速報では呼ばない。モニターに出す速報は、news に全部入る。
  // onHistory は、send({ t: "history" }) で頼んだ今日来た人が届いたときに呼ぶ。
  constructor({
    onStatus,
    onHeadline,
    onHistory,
  }: {
    onStatus: (status: ConnectionStatus) => void;
    onHeadline: (news: NewsItem) => void;
    onHistory: (visitors: readonly Visitor[]) => void;
  }) {
    this.onStatus = onStatus;
    this.onHeadline = onHeadline;
    this.onHistory = onHistory;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") this.heartbeat.stop();
      else if (this.status === "open") this.heartbeat.start();
      else if (this.status === "closed") void this.reconnect();
    });
    // 確かめるスクリプト（scripts/check-rejoin.ts）が、pong が来なかったときと同じく接続を捨てさせる。開発中だけ置く。
    if (import.meta.env.DEV) Object.assign(window, { dropSocket: () => this.abandon(), clockOffset: () => this.clockOffset });
    this.connect();
  }

  // 船で着いた snapshot を受けたか。画面が、船が入ってくるところを見せ始めるときに 1 回だけ true を受け取る。
  takeArrivalByShip(): boolean {
    const byShip = this.byShip;
    this.byShip = false;
    return byShip;
  }

  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  private pendingMoves = 0;
  // 最後に送った道の行き先と、断られたときに同じ操作をやり直す関数。refusals は、続けて断られた回数。
  private lastMove: { readonly map: Placed["map"]; readonly end: Point; readonly again: () => void } | undefined;
  private refusals = 0;

  // again は、この道がサーバーに断られたときに、サーバーの言う位置から同じ操作（歩く・止まる）をやり直す。
  move(placed: Placed, path: Path, decidedAt: number, again: () => void): void {
    if (this.socket?.readyState !== WebSocket.OPEN || this.you === null) return;
    const me = this.members.get(this.you);
    if (!me) return;
    this.send({ t: "move", map: placed.map, path, decidedAt });
    this.pendingMoves++;
    this.lastMove = { map: placed.map, end: path.at(-1) ?? path[0], again };
    this.members.set(this.you, { ...me, ...placed });
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private setStatus(next: ConnectionStatus): void {
    if (next !== "open") {
      clearInterval(this.voiceTimer);
      this.notice.remove();
      this.voice?.destroy();
      this.voice = undefined;
    }
    this.status = next;
    this.onStatus(next);
  }

  private connect(): void {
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
      if (socket !== this.socket) return;
      // pong は JSON の外の、ただの文字列。
      if (event.data === PONG) this.heartbeat.pong();
      else {
        const message = JSON.parse(String(event.data));
        if (message.t === "voice") {
          if (message.stopped) {
            this.speech.micWanted = false;
            // 月替わりを待つ間、町が眠れるように画面から問い合わせる。
            clearInterval(this.voiceTimer);
            this.voiceTimer = setInterval(() => {
              if (this.serverNow() >= message.resetAt && socket.readyState === WebSocket.OPEN)
                socket.send(JSON.stringify({ t: "voice", action: "status", seq: 0 }));
            }, 1000);
            this.voice?.destroy();
            this.voice = undefined;
            this.notice.textContent = "今月はボイスチャットを使えません";
            document.querySelector("#talk")!.prepend(this.notice);
          } else if (message.speakers) {
            clearInterval(this.voiceTimer);
            this.notice.remove();
            (this.voice ??= new Voice(this, socket)).receive(message);
          } else this.voice?.receive(message);
        } else this.receive(message);
      }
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
    clearTimeout(this.clockTimer);
    this.heartbeat.stop();
    // 同じ ID でほかの画面がつないだ（replaced）。つなぎ直すと画面どうしで取り合うので、読み直すまでつながない。
    if (next === "replaced") this.setStatus("replaced");
    else this.retryLater();
  }

  // 少し待ってからつなぎ直す。続けて失敗するたびに、待つ時間を倍にする。見えていない間は待たず、見えたときにつなぎ直す。
  private retryLater(): void {
    this.setStatus("closed");
    if (document.visibilityState === "visible") this.retryTimer = setTimeout(() => void this.reconnect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  // つなぎ直す前に、ログインが切れていないかを聞く。ブラウザからは WebSocket の 401 が見えないので、
  // 聞かずにつなぐと、ログアウトや期限切れのあと、つなぎ直しをくり返す。サーバーに届かないときは、また少し待つ。
  private async reconnect(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.setStatus("connecting");
    const me = await askMe();
    if (me?.ok) this.connect();
    else if (me?.status === 401) this.setStatus("loggedOut");
    else this.retryLater();
  }

  private askTime(remaining: number): void {
    this.send({ t: "clock", sentAt: Date.now() });
    if (remaining > 1) this.clockTimer = setTimeout(() => this.askTime(remaining - 1), 500);
  }

  // 断られた道への返事は、サーバーがまだ歩かせている前の道。そのままだと、離したのに歩き続ける。
  // 知らせが遅れて位置がずれたためなので、返事の道の上からやり直す。扉をくぐる前後で食い違ったときは、やり直さない。
  private retryRefused({ map, motion }: Placed): void {
    const last = this.lastMove, end = motion.path.at(-1) ?? motion.path[0];
    this.lastMove = undefined;
    if (last === undefined || last.map !== map || (last.end.x === end.x && last.end.y === end.y)) this.refusals = 0;
    else if (this.refusals++ < MAX_MOVE_RETRIES) last.again();
  }

  private receive(message: ServerMessage): void {
    switch (message.t) {
      case "clock":
        this.clockSample = bestClockSample(this.clockSample, message.sentAt, Date.now(), message.serverNow);
        this.clockOffset = this.clockSample.offset;
        return;
      case "snapshot":
        this.clockSample = undefined;
        this.askTime(5);
        this.clockOffset = message.serverNow - Date.now();
        this.you = message.you;
        if (message.byShip) this.byShip = true;
        this.harbor.enter(message.voyage, message.serverNow);
        this.pendingMoves = this.refusals = 0;
        this.lastMove = undefined;
        this.members.clear();
        this.said.clear();
        this.speech.clear();
        this.stamped.clear();
        for (const presence of message.members) this.members.set(presence.memberId, presence);
        this.facility = message.facility;
        this.workshops = message.workshops;
        this.layout = withBuildings(TOWN, this.facility.stage, this.workshops);
        this.news = message.news;
        return;
      case "workshops":
        this.workshops = message.workshops;
        this.layout = withBuildings(TOWN, this.facility.stage, this.workshops);
        return;
      case "grew":
        this.facility = message.facility;
        this.workshops = message.workshops;
        this.layout = withBuildings(TOWN, this.facility.stage, this.workshops);
        this.news = [...this.news, message.news].slice(-NEWS_KEPT);
        if (message.headline) this.onHeadline(message.news);
        return;
      case "joined":
        this.members.set(message.presence.memberId, message.presence);
        if (message.voyage !== undefined) this.harbor.join(message.voyage);
        else this.harbor.rejoin(message.presence.memberId);
        return;
      case "left":
        this.members.delete(message.memberId);
        this.said.delete(message.memberId);
        this.stamped.delete(message.memberId);
        return;
      case "dressed": {
        const person = this.members.get(message.memberId);
        if (person) this.members.set(message.memberId, { ...person, look: message.look });
        return;
      }
      case "moved": {
        // 同じ接続では断られた道にも順に返事が来る。最後の返事まで自分の新しい道を残す。
        if (message.memberId === this.you && this.pendingMoves > 0) {
          if (message.decidedAt !== undefined) this.pendingMoves--;
          if (this.pendingMoves > 0) return;
        }
        const presence = this.members.get(message.memberId);
        if (presence) this.members.set(message.memberId, { ...presence, map: message.map, motion: message.motion });
        if (message.memberId === this.you && message.decidedAt !== undefined) this.retryRefused(message);
        return;
      }
      case "said":
        this.said.set(message.memberId, message);
        this.speech.receive(this, message);
        return;
      case "stamped":
        this.stamped.set(message.memberId, message);
        return;
      case "history":
        this.onHistory(message.visitors);
        return;
      default: {
        const unhandled: never = message;
        return unhandled;
      }
    }
  }
}
