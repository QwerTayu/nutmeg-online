import { OUTDOOR, TOWN, type Tile } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { arrivalTile } from "./arrival";

const SPAWN = TOWN.spawn.tile;
const nearSpawn = (tile: Tile) => Math.abs(tile.x - SPAWN.x) <= 2 && Math.abs(tile.y - SPAWN.y) <= 2;
const draws = Array.from({ length: 20 }, (_, i) => () => i / 20);

function aWall(): Tile {
  for (let y = 0; y < OUTDOOR.height; y++) {
    for (let x = 0; x < OUTDOOR.width; x++) if (!OUTDOOR.walkable({ x, y })) return { x, y };
  }
  throw new Error("町に壁がない");
}

describe("arrivalTile", () => {
  test("stands a member on the tile they last walked to", () => {
    const stored = { x: SPAWN.x + 4, y: SPAWN.y };
    expect(OUTDOOR.walkable(stored)).toBe(true);
    expect(arrivalTile(OUTDOOR, SPAWN, stored)).toEqual(stored);
  });

  test.each([
    ["a wall", aWall()],
    ["outside the town", { x: OUTDOOR.width + 3, y: 2 }],
    // 時計塔とモニターのマスを歩けなくする前に、そこまで歩いて止まった人。
    ["under the clock tower", { x: TOWN.structures.tower.x, y: TOWN.structures.tower.y }],
    ["under the monitor", { x: TOWN.structures.monitor.x + 1, y: TOWN.structures.monitor.y + 1 }],
  ])("stands a member whose stored tile is now %s on a walkable tile near the spawn", (_, stored) => {
    expect(OUTDOOR.walkable(stored)).toBe(false);
    for (const random of draws) {
      const tile = arrivalTile(OUTDOOR, SPAWN, stored, random);
      expect(OUTDOOR.walkable(tile)).toBe(true);
      expect(nearSpawn(tile)).toBe(true);
    }
  });

  test("stands a newcomer on a walkable tile near the spawn, not always the same one", () => {
    const tiles = draws.map((random) => arrivalTile(OUTDOOR, SPAWN, null, random));
    expect(tiles.every((tile) => OUTDOOR.walkable(tile) && nearSpawn(tile))).toBe(true);
    expect(new Set(tiles.map((tile) => `${tile.x},${tile.y}`)).size).toBeGreaterThan(1);
  });
});
