// 1 秒に描く回数の上限。画面の更新（requestAnimationFrame）のたびに、そのときの上限を渡して due を呼び、true のときだけ描く。
// 画面の更新の何回に 1 回かで描くので、間隔はいつもそろう。上限の 30 は、60 Hz の画面では 2 回に 1 回、120 Hz の画面では 4 回に 1 回になる。

// 動きがある間（人が歩く・カメラが動く・船が走る）の上限と、町が止まっている間の上限。止まっている間も、波や人の息づかいは動く。
// 動きがある間は 60 回ほどにする。60 にすると、75 Hz と 90 Hz の画面で 2 回に 1 回（37 回・45 回）まで落ちるので、大きめにしておく。
export const MOVING = 85;
export const STILL = 30;

export class Pace {
  private last = -Infinity;

  // time は、画面の更新の時刻（ミリ秒）。perSecond が Infinity なら、画面の更新のたびに描く。
  due(time: number, perSecond: number): boolean {
    const passed = time - this.last;
    // 更新の時刻は 1 ms ほどゆれる。ちょうどの間隔で比べると、早く来た更新を 1 回分待ってしまうので、15% だけ早くてもよいことにする。
    if (passed >= 0 && passed < (1000 / perSecond) * 0.85) return false;
    this.last = time;
    return true;
  }
}
