import type { Path, Tile, TownMap } from "@nutmeg/shared";

const DIRECTIONS: readonly Tile[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

// from から to までのいちばん短い道。歩けるマスだけを上下左右に通る。行けないときは null。
export function findPath(map: TownMap, from: Tile, to: Tile): Path | null {
  if (!map.walkable(from) || !map.walkable(to)) return null;
  const index = (tile: Tile) => tile.y * map.width + tile.x;
  const step = (tile: Tile, d: Tile): Tile => ({ x: tile.x + d.x, y: tile.y + d.y });

  // to から、歩けるマスへの歩数を数える（幅優先探索）。届かないマスは -1。
  const stepsToGo = new Int32Array(map.width * map.height).fill(-1);
  const stepsAt = (tile: Tile) => (map.walkable(tile) ? (stepsToGo[index(tile)] ?? -1) : -1);
  stepsToGo[index(to)] = 0;
  const queue = [to];
  for (let head = 0; head < queue.length && stepsAt(from) < 0; head++) {
    const tile = queue[head] ?? to;
    for (const d of DIRECTIONS) {
      const next = step(tile, d);
      if (!map.walkable(next) || stepsAt(next) >= 0) continue;
      stepsToGo[index(next)] = stepsAt(tile) + 1;
      queue.push(next);
    }
  }
  if (stepsAt(from) < 0) return null;

  // from から歩数が 1 つずつ減るマスをたどる。向きを変えずに行けるなら、まっすぐ進む。
  const rest: Tile[] = [];
  let here = from;
  let heading: Tile | undefined;
  while (stepsAt(here) > 0) {
    const closer = (d: Tile) => stepsAt(step(here, d)) === stepsAt(here) - 1;
    heading = heading !== undefined && closer(heading) ? heading : DIRECTIONS.find(closer);
    if (heading === undefined) return null;
    here = step(here, heading);
    rest.push(here);
  }
  return [from, ...rest];
}
