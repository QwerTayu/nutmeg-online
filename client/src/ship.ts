import type { Point, Tile, TileRect } from "@nutmeg/shared";

// 船で着くところの時間割（ms）。船が海から入り江に入って泊まり、自分の丸が船から船着場に降り、船が海へ戻って消える。
export const SAIL_MS = 2400;
export const STEP_MS = 500;
export const LEAVE_MS = 2000;
// 船が入ってくるところと、戻っていくところ。泊まるところから、マップの下の端の、さらにこのマス数だけ下。
const OFFSHORE_TILES = 4;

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
  const moored = { x: berth.x + berth.width / 2 - 0.5, y: berth.y + berth.height / 2 - 0.5 };
  const offshore = { x: moored.x, y: mapHeight + OFFSHORE_TILES };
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

function between(from: Point, to: Point, t: number): Point {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}
