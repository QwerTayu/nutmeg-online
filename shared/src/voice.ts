import { settle, positionAt, type Placed } from "./motion";
import type { Town } from "./town-map";
export const MAX_LISTEN = 6;
export const RANGE = 3,
  EDGE_GAIN = 0.3;
export function volume(layout: Town, a: Placed, b: Placed, now: number) {
  const x = settle(layout, a, now),
    y = settle(layout, b, now);
  if (x.map !== y.map) return 0;
  const p = positionAt(x.motion, now),
    q = positionAt(y.motion, now);
  const d = Math.hypot(p.x - q.x, p.y - q.y);
  return d > RANGE ? 0 : 1 - ((1 - EDGE_GAIN) * d) / RANGE;
}
export type Speaker = { memberId: string; sessionId: string; trackName: string };
