import { type Path, type Point, clear, locate, onGrid, settle, type Presence, type Lot, holds, standingAt, tileOf, tilesIn, workshopId, type Spot, type Tile, type Town, mapIdIn, mapOf } from "@nutmeg/shared";

const NEAR_SPAWN = 2;

// 町の SQLite に保存した、メンバーが最後に歩き終えるところ。layout は、保存したときの地図の配置の版。
export type StoredSpot = { readonly layout: number; readonly map: string; readonly x: number; readonly y: number };

// 歩いている間に曲がったときの行き先は、この間隔（ミリ秒）より続けては保存しない。
// ジョイスティックを倒したままなぞると、1 秒に何回も道が変わる。SQLite への書き込みは、無料枠が 1 日 10 万行。
export const SAVE_EVERY_MS = 5_000;
// 受けた道の行き先を、今保存するか。止まる道（点が 1 つ）は、いつも保存する。保存しなかった行き先は、見回りのときと、町を出るときに保存する。
export const savesSpot = (path: Path, savedAt: number | undefined, now: number): boolean =>
  path.length === 1 || savedAt === undefined || now - savedAt >= SAVE_EVERY_MS;

// つないだ人を立たせるところ。byShip なら、船で着く。
export type Arrival = { readonly spot: Spot; readonly byShip: boolean };

function nearestGround(town: Town, point: Tile, id = town.spawn.map): Tile {
  const map = mapOf(town, id);
  const distance = (p: Tile) => Math.abs(point.x - p.x) + Math.abs(point.y - p.y);
  return tilesIn({ x: 0, y: 0, width: map.width, height: map.height })
    .filter(p => map.walkable(p) && !map.doors.some(d => d.tile.x === p.x && d.tile.y === p.y))
    .reduce((best, p) => distance(p) < distance(best) ? p : best);
}

export function outsideBuilding(town: Town, tile: Tile): Tile {
  const lots = mapOf(town, town.spawn.map).lots;
  return lots.some(l => l.built && !clear({ walkable: p => !holds(l, p) }, tile)) ? nearestGround(town, tile) : tile;
}

// 新しく建った建物（built）を通る人と、行き先が歩けなくなった人（なくなった扉へ向かう人など）を、近くの歩けるマスに立たせる。中にいた建物がなくなった人は、その建物の前に立たせる。
// 扉をくぐってからまだ歩いていない人は、person ではくぐる前の地図にいる。今いるところは、建物を替える前の町（before）で決める。
export function clearRoute(before: Town, town: Town, built: readonly Lot[], person: Presence, now: number): Presence {
  const outside = mapOf(town, town.spawn.map);
  const here = settle(before, person, now);
  if (!town.maps.has(here.map)) {
    // なくなるのは、工房と鐘楼だけ。
    const { x, y, width, height } = outside.lots.find(l => l.name.startsWith("工房 ") && workshopId(Number(l.name.slice(3))) === here.map) ?? town.structures.tower;
    return { ...person, map: outside.id, motion: standingAt(nearestGround(town, { x: x + Math.floor(width / 2), y: y + height }), now) };
  }
  // なくなった建物から出たあとの人は、くぐった扉もないので、外にいることにし直す。
  const kept = town.maps.has(person.map) ? person : { ...person, ...here };
  if (here.map !== outside.id) return kept;
  const { motion } = here;
  const { point, next } = locate(motion, now);
  const map = { walkable: (p: Tile) => outside.walkable(p) && !built.some(l => holds(l, p)) };
  const passes = (path: readonly Point[]) => path.every((p, i) => clear(map, path[i - 1] ?? p, p));
  // 途中の点は格子に乗らず、壁ぎわでは誤差でぶつかったと見ることがあるので、先に道の全部を見る。
  if (passes(motion.path) || passes([point, ...motion.path.slice(next)])) return kept;
  const tile = nearestGround(town, point);
  return { ...person, map: outside.id, motion: standingAt(tile, now) };
}

// 保存したところが今の地図の配置の版のもので、そのマスが歩けるなら、そこに立たせる。
// 初めて来た人と、配置が替わった（版が上がった）か、地図を直してそのマスが歩けなくなった人は、船で着き、出発点のまわりの歩けるマスに降りる。
export function arrivalOf(town: Town, stored: StoredSpot | null, random: () => number = Math.random): Arrival {
  const map = stored !== null && stored.layout === town.layout ? mapIdIn(town, stored.map) : null;
  if (stored !== null && map !== null) {
    const saved = { x: stored.x, y: stored.y };
    const tile = map === town.spawn.map ? outsideBuilding(town, saved) : saved;
    // 部屋の床だったマスに、あとから扉が付くことがある。扉のマスに立たせると、向こうへ出てしまう。
    const { x, y } = tileOf(saved), onDoor = mapOf(town, map).doors.some(d => d.tile.x === x && d.tile.y === y);
    if ((onDoor || map.startsWith("workshop-")) && onGrid(saved)) {
      return { spot: { map, tile: nearestGround(town, saved, map) }, byShip: false };
    }
    if (onGrid(tile) && clear(mapOf(town, map), tile)) return { spot: { map, tile }, byShip: false };
  }
  return { spot: { map: town.spawn.map, tile: landingTile(town, random) }, byShip: true };
}

function landingTile(town: Town, random: () => number): Tile {
  const { tile: spawn } = town.spawn;
  const map = mapOf(town, town.spawn.map);
  const near: Tile[] = [];
  for (let y = spawn.y - NEAR_SPAWN; y <= spawn.y + NEAR_SPAWN; y++) {
    for (let x = spawn.x - NEAR_SPAWN; x <= spawn.x + NEAR_SPAWN; x++) {
      if (map.walkable({ x, y })) near.push({ x, y });
    }
  }
  return near[Math.floor(random() * near.length)] ?? spawn;
}
