import type { Tile, TownMap } from "@nutmeg/shared";

const NEAR_SPAWN = 2;

// つないだ人を立たせるマス。保存した最後のマスが今の地図で歩けるなら、そこに立たせる。
// 初めて来た人と、地図が替わって最後のマスが町の外や壁の上になった人は、出発点のまわりの歩けるマスからくじで選ぶ。
export function arrivalTile(map: TownMap, stored: Tile | null, random: () => number = Math.random): Tile {
  if (stored !== null && map.walkable(stored)) return stored;
  const near: Tile[] = [];
  for (let y = map.spawn.y - NEAR_SPAWN; y <= map.spawn.y + NEAR_SPAWN; y++) {
    for (let x = map.spawn.x - NEAR_SPAWN; x <= map.spawn.x + NEAR_SPAWN; x++) {
      if (map.walkable({ x, y })) near.push({ x, y });
    }
  }
  return near[Math.floor(random() * near.length)] ?? map.spawn;
}
