import { type Spot, type Tile, type Town, mapIdIn, mapOf } from "@nutmeg/shared";

const NEAR_SPAWN = 2;

// 町の SQLite に保存した、メンバーが最後に歩き終えるところ。layout は、保存したときの地図の配置の版。
export type StoredSpot = { readonly layout: number; readonly map: string; readonly x: number; readonly y: number };

// つないだ人を立たせるところ。byShip なら、船で着く。
export type Arrival = { readonly spot: Spot; readonly byShip: boolean };

// 保存したところが今の地図の配置の版のもので、そのマスが歩けるなら、そこに立たせる。
// 初めて来た人と、配置が替わった（版が上がった）か、地図を直してそのマスが歩けなくなった人は、船で着き、出発点のまわりの歩けるマスに降りる。
export function arrivalOf(town: Town, stored: StoredSpot | null, random: () => number = Math.random): Arrival {
  const map = stored !== null && stored.layout === town.layout ? mapIdIn(town, stored.map) : null;
  if (stored !== null && map !== null && mapOf(town, map).walkable(stored)) {
    return { spot: { map, tile: { x: stored.x, y: stored.y } }, byShip: false };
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
