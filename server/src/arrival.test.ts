import { type MapId, OUTDOOR, TOWN, type Tile, mapOf, regionAt } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { type StoredSpot, arrivalOf } from "./arrival";

const SPAWN = TOWN.spawn.tile;
const OFFICE = mapOf(TOWN, "harbor-office" as MapId);
const nearSpawn = (tile: Tile) => Math.abs(tile.x - SPAWN.x) <= 2 && Math.abs(tile.y - SPAWN.y) <= 2;
const draws = Array.from({ length: 20 }, (_, i) => () => i / 20);
const stored = (map: string, { x, y }: Tile, layout = TOWN.layout): StoredSpot => ({ layout, map, x, y });

function aWall(): Tile {
  for (let y = 0; y < OUTDOOR.height; y++) {
    for (let x = 0; x < OUTDOOR.width; x++) if (!OUTDOOR.walkable({ x, y })) return { x, y };
  }
  throw new Error("町に壁がない");
}

describe("arrivalOf", () => {
  test("stands a member on the tile they last walked to, outside", () => {
    const tile = { x: 20, y: 21 };
    expect(OUTDOOR.walkable(tile)).toBe(true);
    expect(arrivalOf(TOWN, stored("town", tile))).toEqual({ spot: { map: OUTDOOR.id, tile }, byShip: false });
  });

  test("stands a member who last walked into the harbour office inside it", () => {
    const tile = { x: 3, y: 5 };
    expect(OFFICE.walkable(tile)).toBe(true);
    expect(arrivalOf(TOWN, stored("harbor-office", tile))).toEqual({ spot: { map: OFFICE.id, tile }, byShip: false });
  });

  test.each<[string, StoredSpot]>([
    ["saved under an older layout of the town", stored("town", { x: 20, y: 21 }, TOWN.layout - 1)],
    ["on a map the town no longer has", stored("tavern", { x: 3, y: 3 })],
    ["now a wall", stored("town", aWall())],
    ["outside the map", stored("town", { x: OUTDOOR.width + 3, y: 2 })],
    ["under the bell tower", stored("town", { x: TOWN.structures.tower.x, y: TOWN.structures.tower.y })],
  ])("brings a member whose saved tile is %s in by ship, onto the pier", (_, saved) => {
    for (const random of draws) {
      const { spot, byShip } = arrivalOf(TOWN, saved, random);
      expect(byShip).toBe(true);
      expect(spot.map).toBe(OUTDOOR.id);
      expect(OUTDOOR.walkable(spot.tile)).toBe(true);
      expect(nearSpawn(spot.tile)).toBe(true);
    }
  });

  test("brings a newcomer in by ship onto a walkable tile of the pier, not always the same one", () => {
    const arrivals = draws.map((random) => arrivalOf(TOWN, null, random));
    expect(arrivals.every(({ byShip }) => byShip)).toBe(true);
    expect(arrivals.every(({ spot }) => spot.map === OUTDOOR.id && OUTDOOR.walkable(spot.tile) && nearSpawn(spot.tile))).toBe(true);
    expect(arrivals.every(({ spot }) => regionAt(OUTDOOR, spot.tile).name === "船着場")).toBe(true);
    expect(new Set(arrivals.map(({ spot }) => `${spot.tile.x},${spot.tile.y}`)).size).toBeGreaterThan(1);
  });
});
