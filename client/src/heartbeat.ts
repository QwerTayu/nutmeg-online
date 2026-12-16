import { PING_INTERVAL_MS, PONG_TIMEOUT_MS } from "@nutmeg/shared";

// 生存確認。start するとすぐに ping を送り、そのあと PING_INTERVAL_MS ごとに送る。
// 送った ping に PONG_TIMEOUT_MS 以内に pong が来なければ、止まって dead を呼ぶ。
export class Heartbeat {
  private readonly ping: () => void;
  private readonly dead: () => void;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(ping: () => void, dead: () => void) {
    this.ping = ping;
    this.dead = dead;
  }

  start(): void {
    this.stop();
    this.beat();
    this.pingTimer = setInterval(() => this.beat(), PING_INTERVAL_MS);
  }

  pong(): void {
    clearTimeout(this.pongTimer);
    this.pongTimer = undefined;
  }

  stop(): void {
    clearInterval(this.pingTimer);
    this.pong();
  }

  private beat(): void {
    this.ping();
    // 前の ping の pong を待っている間は、その期限のまま待つ。
    this.pongTimer ??= setTimeout(() => {
      this.stop();
      this.dead();
    }, PONG_TIMEOUT_MS);
  }
}
