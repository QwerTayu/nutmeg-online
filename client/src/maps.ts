import { type MapId, type Point, type Tile, type Town, type TownMap, holds, mapOf } from "@nutmeg/shared";
import { TILE_PX } from "./scale";

// マップどうしの間（マス）。どの画面の幅よりも広くし、カメラにほかのマップが映らないようにする。
const GAP_TILES = 100;

// 町のマップを 1 枚の絵の上に横に並べ、それぞれの左上を決める（町の px）。屋外の港町を 0,0 に置き、建物の中はその右に並べる。
// カメラは自分のいるマップの中だけを映すので、マップを切り替えるのは、カメラの範囲を変えることになる。
export function mapOrigins(town: Town): ReadonlyMap<MapId, Point> {
  const origins = new Map<MapId, Point>();
  let x = 0;
  const outdoor = mapOf(town, town.spawn.map);
  for (const map of [outdoor, ...[...town.maps.values()].filter((m) => m !== outdoor)]) {
    origins.set(map.id, { x, y: 0 });
    x += (map.width + GAP_TILES) * TILE_PX;
  }
  return origins;
}

// タップしたマスに向かうときの行き先。建っている建物の上なら、その扉まで歩く。
export function tapTarget(map: TownMap, tile: Tile): Tile {
  const lot = map.lots.find((l) => l.built && holds(l, tile));
  return map.doors.find((door) => lot !== undefined && holds(lot, door.tile))?.tile ?? tile;
}
