import { TOWN_MAP, type Tile } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { arrivalTile } from "./arrival";

const nearSpawn = (tile: Tile) => Math.abs(tile.x - TOWN_MAP.spawn.x) <= 2 && Math.abs(tile.y - TOWN_MAP.spawn.y) <= 2;
const draws = Array.from({ length: 20 }, (_, i) => () => i / 20);

function aWall(): Tile {
  for (let y = 0; y < TOWN_MAP.height; y++) {
    for (let x = 0; x < TOWN_MAP.width; x++) if (!TOWN_MAP.walkable({ x, y })) return { x, y };
  }
  throw new Error("町に壁がない");
}

describe("arrivalTile", () => {
  test("stands a member on the tile they last walked to", () => {
    const stored = { x: TOWN_MAP.spawn.x + 4, y: TOWN_MAP.spawn.y };
    expect(TOWN_MAP.walkable(stored)).toBe(true);
    expect(arrivalTile(TOWN_MAP, stored)).toEqual(stored);
  });

  test.each([
    ["a wall", aWall()],
    ["outside the town", { x: TOWN_MAP.width + 3, y: 2 }],
    // 時計塔とモニターのマスを歩けなくする前に、そこまで歩いて止まった人。
    ["under the clock tower", { x: TOWN_MAP.structures.tower.x, y: TOWN_MAP.structures.tower.y }],
    ["under the monitor", { x: TOWN_MAP.structures.monitor.x + 1, y: TOWN_MAP.structures.monitor.y + 1 }],
  ])("stands a member whose stored tile is now %s on a walkable tile near the spawn", (_, stored) => {
    expect(TOWN_MAP.walkable(stored)).toBe(false);
    for (const random of draws) {
      const tile = arrivalTile(TOWN_MAP, stored, random);
      expect(TOWN_MAP.walkable(tile)).toBe(true);
      expect(nearSpawn(tile)).toBe(true);
    }
  });

  test("stands a newcomer on a walkable tile near the spawn, not always the same one", () => {
    const tiles = draws.map((random) => arrivalTile(TOWN_MAP, null, random));
    expect(tiles.every((tile) => TOWN_MAP.walkable(tile) && nearSpawn(tile))).toBe(true);
    expect(new Set(tiles.map((tile) => `${tile.x},${tile.y}`)).size).toBeGreaterThan(1);
  });
});
