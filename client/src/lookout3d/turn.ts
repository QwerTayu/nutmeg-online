// 方角は北から時計回り、傾きは下向きが正。どちらも度。
export const EYE = 165;
export type View = { yaw: number; pitch: number };
export const south = (): View => ({ yaw: 180, pitch: 5 });
export const fov = (aspect: number) => Math.max(54, 60 - 6 * Math.max(0, aspect - 1));

export function turn(view: View, dx: number, dy: number): View {
  return { yaw: (((view.yaw + dx) % 360) + 360) % 360, pitch: Math.max(-20, Math.min(25, view.pitch + dy)) };
}

// 指が右へ動いた分だけ左を見る。速度は度/ミリ秒で持ち、離してから指数的に落とす。
export class Turning {
  view = south();
  private speed: [number, number] = [0, 0];
  stop() {
    this.speed = [0, 0];
  }
  drag(dx: number, dy: number, ms: number, degrees: number) {
    const x = -dx * degrees,
      y = -dy * degrees;
    this.view = turn(this.view, x, y);
    // 速く払っても、離してから回るのはボタン 1 回分まで。
    const span = Math.max(ms, 8, (Math.hypot(x, y) * 140) / 45);
    this.speed = [x / span, y / span];
  }
  slide(ms: number, reduced: boolean) {
    const [x, y] = this.speed;
    if (!x && !y) return;
    if (reduced || Math.hypot(x, y) < 0.0001) {
      this.stop();
      return;
    }
    const decay = Math.exp(-ms / 140),
      distance = 140 * (1 - decay);
    this.view = turn(this.view, x * distance, y * distance);
    this.speed = [x * decay, y * decay];
  }
}
