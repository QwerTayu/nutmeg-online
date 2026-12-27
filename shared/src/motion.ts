import type { Door, MapId, Spot, Town, TownMap } from "./town-map";

export type Tile = { readonly x: number; readonly y: number };

export type Point = { readonly x: number; readonly y: number };

export type Path = readonly [Point, ...Point[]];

export type Motion = {
  readonly path: Path;
  readonly startedAt: number;
  readonly speed: number;
};

export const WALK_SPEED = 4;
export const MAX_PATH_TILES = 128;
export const MAX_LENGTH = 128;
export const BODY_HALF = 0.3;
export const GRID = 16;

export function snap({ x, y }: Point): Point {
  return { x: Math.round(x * GRID) / GRID, y: Math.round(y * GRID) / GRID };
}

export function onGrid(p: Point): boolean {
  const q = snap(p);
  return Number.isFinite(p.x) && Number.isFinite(p.y) && p.x === q.x && p.y === q.y;
}

export function tileOf({ x, y }: Point): Tile {
  return { x: Math.round(x), y: Math.round(y) };
}

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

export function pathLength(path: Path): number {
  let length = 0, prev = path[0];
  for (const p of path) {
    length += distance(prev, p);
    prev = p;
  }
  return length;
}

// 壁を体の半幅だけ広げる。区間の外接矩形と重なり、直線の両側に角があれば衝突する。
export function clear(map: Pick<TownMap, "walkable">, a: Point, b = a): boolean {
  const r = 0.5 + BODY_HALF;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (let y = Math.floor(Math.min(a.y, b.y) - r) + 1; y < Math.max(a.y, b.y) + r; y++) {
    for (let x = Math.floor(Math.min(a.x, b.x) - r) + 1; x < Math.max(a.x, b.x) + r; x++) {
      if ((dx || dy) && Math.abs(dx * (y - a.y) - dy * (x - a.x)) >= r * (Math.abs(dx) + Math.abs(dy))) continue;
      if (!map.walkable({ x, y })) return false;
    }
  }
  return true;
}

// どのマップの上の、どの motion か。
export type Placed = { readonly map: MapId; readonly motion: Motion };

export function standingAt(tile: Tile, now: number): Motion {
  return { path: [tile], startedAt: now, speed: WALK_SPEED };
}

// 道を歩き終える時刻。
export function walkEndsAt(motion: Motion): number {
  return motion.startedAt + (pathLength(motion.path) / motion.speed) * 1000;
}

function doorAt(town: Town, { map, tile }: Spot): Door | undefined {
  tile = tileOf(tile);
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

export function locate({ path, startedAt, speed }: Motion, now: number) {
  let left = Math.max(0, now - startedAt) * speed / 1000;
  let a = path[0], travelled = 0;
  for (const [i, b] of path.entries()) {
    const len = distance(a, b);
    if (left < len) {
      const f = left / len;
      const point = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      return { point, travelled: travelled + left, next: i };
    }
    travelled += len;
    left -= len;
    a = b;
  }
  return { point: a, travelled, next: path.length };
}

export function positionAt(motion: Motion, now: number): Point {
  return locate(motion, now).point;
}

// 1/16 マスの点に丸めたときに、いちばん大きくずれる長さ（対角の半分）。道からこれより離れていない点では、道を付け替えられる。
export const JOIN_SLACK = Math.SQRT2 / GRID / 2 + 1e-9;

// 今の道を付け替える点。斜めの区間では、両軸を別々に丸めると道を外れるので、まず区間の上の格子点を選ぶ。
// 区間の傾きによっては、格子点が 1 マス近く離れる。そのときは、道のすぐ脇の点を使う（壁に体がかかるときは、格子点に戻す）。
// ahead は、止まるときに後戻りしないよう、進む側の点を選ぶ。
export function routePoint(map: Pick<TownMap, "walkable">, motion: Motion, now: number, rounding: "nearest" | "ahead" = "nearest"): Point {
  const { point, next } = locate(motion, now);
  const a = motion.path[next - 1], b = motion.path[next];
  if (!a || !b) return point;
  let n = Math.abs(b.x - a.x) * GRID, m = Math.abs(b.y - a.y) * GRID;
  while (m) [n, m] = [m, n % m];
  const length = distance(a, b), along = (f: number) => snap({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) });
  const round = rounding === "ahead" ? Math.ceil : Math.round;
  const onLine = along(round(distance(a, point) * n / length) / n);
  if (length / n <= 2 * JOIN_SLACK) return onLine;
  const beside = along(Math.min(1, (distance(a, point) + (rounding === "ahead" ? JOIN_SLACK : 0)) / length));
  return clear(map, a, beside) && clear(map, beside, b) ? beside : onLine;
}

export function tileAhead(motion: Motion, now: number): Tile {
  const { point, next } = locate(motion, now);
  return distance(point, motion.path[next - 1] ?? point) === 0
    ? point : motion.path[next] ?? point;
}

export type MoveRejection = "too-long" | "out-of-bounds" | "blocked" | "off-grid" | "duplicate" | "off-path";
export type Reroute = { readonly ok: true; readonly motion: Motion } | { readonly ok: false; readonly reason: MoveRejection };

export function validatePath(map: TownMap, path: Path): MoveRejection | undefined {
  if (path.length > MAX_PATH_TILES || pathLength(path) > MAX_LENGTH) return "too-long";
  let prev = path[0];
  for (const [i, p] of path.entries()) {
    if (!onGrid(p)) return "off-grid";
    const { x, y } = tileOf(p);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return "out-of-bounds";
    if (i && !distance(prev, p)) return "duplicate";
    if (!clear(map, prev, p)) return "blocked";
    prev = p;
  }
}

// 各頂点までの距離と、付け替える点が道のどこにあるかを求める。交差点では今に近い方を選ぶ。
// slack が 0 なら道の上の点だけ、0 より大きければ、道からその長さまで離れた点も受ける。
function joinDistance(path: Path, target: Point, travelled: number, slack: number) {
  const offsets: number[] = [];
  let offset = 0, join = Infinity, a = path[0];
  for (const b of path) {
    const len = distance(a, b);
    const dx = target.x - a.x, dy = target.y - a.y;
    const along = len && Math.min(len, Math.max(0, (dx * (b.x - a.x) + dy * (b.y - a.y)) / len));
    const on = slack
      ? Math.hypot(dx - (len && along / len) * (b.x - a.x), dy - (len && along / len) * (b.y - a.y)) <= slack
      : dx * (b.y - a.y) === dy * (b.x - a.x) && dx * (target.x - b.x) <= 0 && dy * (target.y - b.y) <= 0;
    if (on) {
      const at = offset + (slack ? along : distance(a, target));
      if (Math.abs(at - travelled) < Math.abs(join - travelled)) join = at;
    }
    offset += len;
    offsets.push(offset);
    a = b;
  }
  return { offsets, join };
}

export function rerouteMove({ current, path, now, map }: {
  current: Motion; path: Path; now: number; map: TownMap;
}): Reroute {
  const reason = validatePath(map, path);
  if (reason) return { ok: false, reason };
  const { travelled } = locate(current, now);
  const near = (at: number) => Math.abs(at - travelled) <= 1 + 1e-9;
  const exact = joinDistance(current.path, path[0], travelled, 0);
  const { offsets, join } = near(exact.join) ? exact : joinDistance(current.path, path[0], travelled, JOIN_SLACK);
  if (!near(join)) return { ok: false, reason: "off-path" };
  // 道の脇の点が今いるところのすぐそばなら、そこから歩き出す。ずれは 1 ボクセルほどで、向きを変えて戻るより自然に見える。
  if (join !== exact.join && Math.abs(join - travelled) <= JOIN_SLACK) return { ok: true, motion: { path, startedAt: now, speed: WALK_SPEED } };

  // 今いる区間の後ろの頂点から、曲がり角を残して付け替え点までたどる。
  const forward = join > travelled;
  const lead: Point[] = [];
  let offset = 0;
  const indices = [...offsets.keys()];
  if (!forward) indices.reverse();
  for (const i of indices) {
    const at = offsets[i]!, p = current.path[i]!;
    if (forward ? at >= join : at <= join) break;
    if (forward ? at <= travelled : at >= travelled) {
      lead.length = 0;
      offset = Math.abs(travelled - at);
    }
    lead.push(p);
  }
  if (Math.abs(join - travelled) < 1e-9) lead.length = 0;
  const route: Path = lead.length ? [lead[0]!, ...lead.slice(1), ...path] : path;
  const invalid = lead.length ? validatePath(map, route) : undefined;
  if (invalid) return { ok: false, reason: invalid };
  return { ok: true, motion: { path: route, startedAt: now - (lead.length ? offset : 0) * 1000 / WALK_SPEED, speed: WALK_SPEED } };
}
