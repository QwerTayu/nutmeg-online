import { OUTBOUND_MS, type Point, SAIL_MS, STEP_MS, type Tile, type TileRect, VOYAGE_MS } from "@nutmeg/shared";

// 船で着くところの時間割（ms）。船が海から入り江に入って泊まり（SAIL_MS）、自分の丸が船から船着場に降り（STEP_MS）、船が海へ戻って消える。
export const LEAVE_MS = 2000;
// 船が入ってくるところと、戻っていくところ。泊まるところから、マップの下の端の、さらにこのマス数だけ下。
const OFFSHORE_TILES = 4;
// 3D の町の船が沖から戻り始めるときの速さ。港までを SAIL_MS で進む平均の速さの、何倍か。
const GLIDE = 0.3;

// 船で着いてから elapsed ms たったときの、船と自分の丸。どちらもマスの単位で、マスの左上が整数。
// you が null なら、丸は町が決めたマスに描く（降りたあと）。ship が null なら、船はもう見えない。
export type Arrival = {
  readonly ship: { readonly at: Point; readonly alpha: number } | null;
  readonly you: Point | null;
  // 降り終えて、タップで歩けるようになった。
  readonly landed: boolean;
};

// berth は船が泊まる四角、landing は丸が降りるマス、mapHeight はマップの高さ（マス）。
export function arrivalAt(elapsed: number, berth: TileRect, landing: Tile, mapHeight: number): Arrival {
  const { moored, offshore } = courseOf(berth, mapHeight);
  if (elapsed < SAIL_MS) {
    const at = between(offshore, moored, easeOut(Math.max(0, elapsed) / SAIL_MS));
    return { ship: { at, alpha: 1 }, you: at, landed: false };
  }
  if (elapsed < SAIL_MS + STEP_MS) {
    return { ship: { at: moored, alpha: 1 }, you: between(moored, landing, (elapsed - SAIL_MS) / STEP_MS), landed: false };
  }
  const leaving = (elapsed - SAIL_MS - STEP_MS) / LEAVE_MS;
  if (leaving >= 1) return { ship: null, you: null, landed: true };
  return { ship: { at: between(moored, offshore, leaving * leaving), alpha: 1 - leaving }, you: null, landed: true };
}

// 3D の町の船の、港を出てから elapsed ms たったときの場所（@nutmeg/shared の Voyage）。
export type Sailing = {
  readonly ship: Point;
  // 沖に着くまで。まだだれも乗せていない。
  readonly outbound: boolean;
  // 乗っている人が、船着場へどこまで降りたか。0 なら甲板の上で、1 に近いほど、降りるマスに近い。
  readonly ashore: number;
};

// 港に泊まっている船が沖へ出て、人を乗せて戻る。航海が終われば null（船は泊まっている）。
// 乗っている人の画面（aboard）では、船が港を出て沖に着くまでの間、船は港の外から沖へ、ゆっくり近づく。沖からの戻り方は、どの画面でも同じ。
export function sailingAt(elapsed: number, berth: TileRect, mapHeight: number, aboard: boolean): Sailing | null {
  const { moored, offshore } = courseOf(berth, mapHeight);
  if (elapsed >= VOYAGE_MS) return null;
  if (elapsed < OUTBOUND_MS) {
    const t = Math.max(0, elapsed) / OUTBOUND_MS;
    const ship = aboard ? between(offshore, moored, (GLIDE * (t - 1) * OUTBOUND_MS) / SAIL_MS) : between(moored, offshore, t * t * (3 - 2 * t));
    return { ship, outbound: true, ashore: 0 };
  }
  const back = Math.min(1, (elapsed - OUTBOUND_MS) / SAIL_MS);
  // GLIDE の速さで動き出し、泊まるところで止まる 3 次の曲線。
  const ship = between(offshore, moored, back * back * (3 - 2 * back) + GLIDE * back * (1 - back) ** 2);
  return { ship, outbound: false, ashore: Math.max(0, elapsed - OUTBOUND_MS - SAIL_MS) / STEP_MS };
}

// 船の泊まるところと、沖。
function courseOf(berth: TileRect, mapHeight: number): { moored: Point; offshore: Point } {
  const moored = { x: berth.x + berth.width / 2 - 0.5, y: berth.y + berth.height / 2 - 0.5 };
  return { moored, offshore: { x: moored.x, y: mapHeight + OFFSHORE_TILES } };
}

function between(from: Point, to: Point, t: number): Point {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}
