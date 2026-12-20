import { type MoveRejection, type Path, type Placed, rerouteMove, restingSpot, settle } from "./motion";
import { type Spot, type Town, mapOf } from "./town-map";

// 道を受けたときの結果。placed は歩き出した人のマップと motion、rest は歩き終えたあとにいるところ（扉なら、扉の向こう）。
// other-map は、画面が道を作ったマップが、今いるマップでない（扉をくぐる前後の行き違い）。
export type Walk =
  | { readonly ok: true; readonly placed: Placed; readonly rest: Spot }
  | { readonly ok: false; readonly reason: MoveRejection | "other-map" };

// map の上に作った path を歩き出す。道は、今いるマップ（扉をくぐり終えていれば、向こうのマップ）の上で確かめる。
export function walk(town: Town, current: Placed, map: string, path: Path, now: number): Walk {
  const here = settle(town, current, now);
  if (here.map !== map) return { ok: false, reason: "other-map" };
  const rerouted = rerouteMove({ current: here.motion, path, now, map: mapOf(town, here.map) });
  if (!rerouted.ok) return rerouted;
  const { motion } = rerouted;
  return { ok: true, placed: { map: here.map, motion }, rest: restingSpot(town, { map: here.map, tile: motion.path.at(-1) ?? motion.path[0] }) };
}

const MAX_MOVE_DELAY_MS = 500;

export function receivedWalk(town: Town, current: Placed, move: { map: string; path: Path; decidedAt?: number },
  now: number, previous?: number) {
  const { decidedAt } = move;
  const at = decidedAt !== undefined && decidedAt <= now && now - decidedAt <= MAX_MOVE_DELAY_MS &&
    (previous === undefined || decidedAt >= previous) ? decidedAt : now;
  return { at, walked: walk(town, current, move.map, move.path, at) };
}
