import { TOWN, distance, type MapId, type Point, type Tile, type Town, type TownMap, holds, mapOf } from "@nutmeg/shared";
import { TILE_PX } from "./scale";

// マップどうしの間（マス）。どの画面の幅よりも広くし、カメラにほかのマップが映らないようにする。
const GAP_TILES = 100;

// 町のマップを 1 枚の絵の上に横に並べ、それぞれの左上を決める（町の px）。屋外の港町を 0,0 に置き、建物の中はその右に並べる。
// カメラは自分のいるマップの中だけを映すので、マップを切り替えるのは、カメラの範囲を変えることになる。
export function mapOrigins(town: Town): ReadonlyMap<MapId, Point> {
  const origins = new Map<MapId, Point>();
  let x = 0;
  const outdoor = mapOf(town, town.spawn.map);
  // 町にまだない建物の中（建ち途中の鐘楼）の分も空けておく。はじめに描いた絵と、あとから並べる工房の中が重ならないようにする。
  for (const map of [outdoor, ...[...new Map([...TOWN.maps, ...town.maps]).values()].filter((m) => m.id !== outdoor.id)]) {
    origins.set(map.id, { x, y: 0 });
    x += (map.width + GAP_TILES) * TILE_PX;
  }
  return origins;
}

// 全体マップでは扉の前で止まる。町では扉そのものか、入口が一つの建物を押すと中に入る。
export function buildingTarget(map: TownMap, tile: Tile, town: Town, from?: Tile): Tile | undefined {
  const lot = map.lots.find(l => l.built && holds(l, tile));
  if (!lot) return;
  const doors = map.doors.filter(d => holds(lot, d.tile));
  const far = (p: Tile) => distance(p, from ?? tile);
  const door = doors.sort((a, b) => far(a.tile) - far(b.tile))[0];
  if (!door) return;
  if (!from && (doors.length === 1 || far(door.tile) === 0)) return door.tile;
  const exit = mapOf(town, door.to.map).doors.find(d => d.to.map === map.id && distance(d.to.tile, door.tile) === 1);
  return exit?.to.tile;
}

export function tapTarget(map: TownMap, tile: Tile, town = TOWN): Tile {
  return buildingTarget(map, tile, town) ?? tile;
}
