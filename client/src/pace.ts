// 1 秒に描く回数の上限。画面の更新（requestAnimationFrame）のたびに due を呼び、true のときだけ描く。
// 画面の更新の何回に 1 回かで描くので、間隔はいつもそろう。上限の 30 は、60 Hz の画面では 2 回に 1 回、120 Hz の画面では 4 回に 1 回になる。
export class Pace {
  private last = -Infinity;

  // perSecond が Infinity なら、画面の更新のたびに描く。
  constructor(private readonly perSecond: number) {}

  // time は、画面の更新の時刻（ミリ秒）。
  due(time: number): boolean {
    const passed = time - this.last;
    // 更新の時刻は 1 ms ほどゆれる。ちょうどの間隔で比べると、早く来た更新を 1 回分待ってしまうので、15% だけ早くてもよいことにする。
    if (passed >= 0 && passed < (1000 / this.perSecond) * 0.85) return false;
    this.last = time;
    return true;
  }
}
