import type { MemberId } from "./protocol";

// 港に泊まっている船が、初めて来た人を迎えに沖へ出て、乗せて戻る 1 回の航海。
// サーバーが、出た時刻と乗った人を決めて、町にいる画面に知らせる。どの画面も、この時刻から船と人の場所を計算するので、同じ時に同じところに見える。

// 港を出て沖に着くまで・沖から戻って泊まるまで・乗っている人が船着場に降りるまで（ms）。
export const OUTBOUND_MS = 2000;
export const SAIL_MS = 2400;
export const STEP_MS = 500;
// 港を出てから、船が港に戻って泊まるまでと、みんなが降り終えるまで。
export const MOORED_MS = OUTBOUND_MS + SAIL_MS;
export const VOYAGE_MS = MOORED_MS + STEP_MS;
// 甲板に立てる人数。立つところは client/src/display3d/arrival.ts にある。
export const SHIP_SEATS = 4;

export type Voyage = {
  // 港を出た時刻（サーバーの時計）。航海を見分けるのにも使う。
  readonly sailedAt: number;
  // 乗った人。並びの番号が、甲板の立つところ。町を出た人や、先に歩き出した人も残す（ほかの人の立つところが変わらないように）。
  readonly riders: readonly MemberId[];
};
