import type { Door, MapId, Spot, Town, TownMap } from "./town-map";

export type Tile = { readonly x: number; readonly y: number };

export type Point = { readonly x: number; readonly y: number };

export type Path = readonly [Tile, ...Tile[]];

export type Motion = {
  readonly path: Path;
  readonly startedAt: number;
  readonly speed: number;
};

export const WALK_SPEED = 4;
// 40×30 の町では、いちばん遠い 2 マスの間の道が 65 マスになる（shared/src/town-map.test.ts で数える）。
// Tiled で壁を足して道が延びても収まるように、倍の余裕を見る。道が 128 マスでも、socket の attachment は約 2 KB。
export const MAX_PATH_TILES = 128;

// どのマップの上の、どの motion か。
export type Placed = { readonly map: MapId; readonly motion: Motion };

export function standingAt(tile: Tile, now: number): Motion {
  return { path: [tile], startedAt: now, speed: WALK_SPEED };
}

// 道を歩き終える時刻。
export function walkEndsAt(motion: Motion): number {
  return motion.startedAt + ((motion.path.length - 1) / motion.speed) * 1000;
}

function doorAt(town: Town, { map, tile }: Spot): Door | undefined {
  return town.maps.get(map)?.doors.find((door) => door.tile.x === tile.x && door.tile.y === tile.y);
}

// spot まで歩いて止まった人がいるところ。扉のマスなら、扉の向こうのマス。
export function restingSpot(town: Town, spot: Spot): Spot {
  return doorAt(town, spot)?.to ?? spot;
}

// now の時点で、その人がいるマップと motion。扉のマスまで歩き終えていれば、扉の向こうのマスに、着いた時刻から立っている。
// 画面もサーバーも同じ道と時刻からこれを計算するので、扉をくぐるのにメッセージは要らない。
export function settle(town: Town, placed: Placed, now: number): Placed {
  const end = walkEndsAt(placed.motion);
  const last = placed.motion.path.at(-1) ?? placed.motion.path[0];
  const door = now < end ? undefined : doorAt(town, { map: placed.map, tile: last });
  return door === undefined ? placed : { map: door.to.map, motion: standingAt(door.to.tile, end) };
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

export type MoveRejection = "too-long" | "out-of-bounds" | "blocked" | "not-adjacent" | "off-path";

export type Reroute = { readonly ok: true; readonly motion: Motion } | { readonly ok: false; readonly reason: MoveRejection };

// path[0] が今の道の上にあれば受ける。今いるところから今の道に沿って path[0] まで歩き、そのあと path をたどる。
// 歩き始めた時刻を前にずらし、now の位置を今の位置と同じにする。
export function rerouteMove({
  current,
  path,
  now,
  map,
}: {
  current: Motion;
  path: Path;
  now: number;
  map: TownMap;
}): Reroute {
  if (path.length > MAX_PATH_TILES) return { ok: false, reason: "too-long" };
  if (!path.every((tile) => tile.x >= 0 && tile.y >= 0 && tile.x < map.width && tile.y < map.height)) {
    return { ok: false, reason: "out-of-bounds" };
  }
  if (!path.every(map.walkable)) return { ok: false, reason: "blocked" };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (a === undefined || b === undefined || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) {
      return { ok: false, reason: "not-adjacent" };
    }
  }

  const travelled = tilesTravelled(current, now);
  let join = -1;
  current.path.forEach((tile, k) => {
    const isStart = tile.x === path[0].x && tile.y === path[0].y;
    if (isStart && (join < 0 || Math.abs(k - travelled) < Math.abs(join - travelled))) join = k;
  });
  if (join < 0) return { ok: false, reason: "off-path" };

  // 戻るときは、今いる区間の先のマスから始める。どちらに向かっても、now の位置が始まりのマスと次のマスの間に来る。
  const here = Math.floor(travelled);
  const from = join <= here && travelled > here ? here + 1 : here;
  const lead = from <= join ? current.path.slice(from, join) : current.path.slice(join + 1, from + 1).reverse();
  if (!lead.every(map.walkable)) return { ok: false, reason: "blocked" };
  const [start = path[0], ...rest] = [...lead, ...path];
  const tiles: Path = [start, ...rest];
  if (tiles.length > MAX_PATH_TILES) return { ok: false, reason: "too-long" };
  const offset = Math.abs(travelled - from);
  return { ok: true, motion: { path: tiles, startedAt: now - (offset / WALK_SPEED) * 1000, speed: WALK_SPEED } };
}
