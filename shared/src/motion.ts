export type Tile = { readonly x: number; readonly y: number };

export type Point = { readonly x: number; readonly y: number };

export type Path = readonly [Tile, ...Tile[]];

export type Motion = {
  readonly path: Path;
  readonly startedAt: number;
  readonly speed: number;
};

export type Bounds = { readonly width: number; readonly height: number };

export const TOWN_BOUNDS: Bounds = { width: 20, height: 14 };
export const WALK_SPEED = 4;
export const MAX_PATH_TILES = 64;

export function standingAt(tile: Tile, now: number): Motion {
  return { path: [tile], startedAt: now, speed: WALK_SPEED };
}

function tilesTravelled(motion: Motion, now: number): number {
  const elapsedSeconds = Math.max(0, now - motion.startedAt) / 1000;
  return Math.min(elapsedSeconds * motion.speed, motion.path.length - 1);
}

export function positionAt(motion: Motion, now: number): Point {
  const { path } = motion;
  const travelled = tilesTravelled(motion, now);
  const i = Math.floor(travelled);
  const from = path[i];
  const to = path[i + 1];
  if (from === undefined || to === undefined) return path.at(-1) ?? path[0];
  const f = travelled - i;
  return { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f };
}

export function tileAhead(motion: Motion, now: number): Tile {
  return motion.path[Math.ceil(tilesTravelled(motion, now))] ?? motion.path[0];
}

export type MoveRejection = "too-long" | "out-of-bounds" | "not-adjacent" | "far-start";

export type MoveVerdict = { readonly ok: true } | { readonly ok: false; readonly reason: MoveRejection };

export function validateMove({
  current,
  path,
  now,
  bounds,
}: {
  current: Motion;
  path: Path;
  now: number;
  bounds: Bounds;
}): MoveVerdict {
  if (path.length > MAX_PATH_TILES) return { ok: false, reason: "too-long" };
  if (!path.every((tile) => tile.x >= 0 && tile.y >= 0 && tile.x < bounds.width && tile.y < bounds.height)) {
    return { ok: false, reason: "out-of-bounds" };
  }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (a === undefined || b === undefined || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) {
      return { ok: false, reason: "not-adjacent" };
    }
  }
  const here = positionAt(current, now);
  const start = path[0];
  if (Math.max(Math.abs(start.x - here.x), Math.abs(start.y - here.y)) > 1) {
    return { ok: false, reason: "far-start" };
  }
  return { ok: true };
}
