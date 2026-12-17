import { TOWN_MAP, type Path, type Tile, type TownMap, rerouteMove, regionAt, standingAt } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { findPath } from "./path";

// 文字で書いた地図。# は歩けないマス。
function mapOf(rows: readonly string[]): TownMap {
  return {
    width: rows[0]?.length ?? 0,
    height: rows.length,
    regions: [],
    // 道探しでは使わない。歩けないマスは # で書く。
    structures: { tower: { x: 0, y: 0, width: 0, height: 0 }, monitor: { x: 0, y: 0, width: 0, height: 0 } },
    spawn: { x: 0, y: 0 },
    walkable: ({ x, y }) => rows[y]?.[x] === ".",
  };
}

const steps = (path: Path) => path.length - 1;
const crossesNoWall = (map: TownMap, path: Path) =>
  path.every((tile) => map.walkable(tile)) &&
  path.slice(1).every((tile, i) => {
    const prev = path[i];
    return prev !== undefined && Math.abs(tile.x - prev.x) + Math.abs(tile.y - prev.y) === 1;
  });

describe("findPath", () => {
  const open = mapOf([".....", ".....", ".....", "....."]);
  // 真ん中に壁があり、下の端だけ通れる。
  const wall = mapOf(["..#..", "..#..", "..#..", "....."]);
  // 右上の 1 マスは壁で囲まれている。
  const closed = mapOf(["...#.", "...##", ".....", "....."]);

  test("walks across, then down, on open ground", () => {
    expect(findPath(open, { x: 1, y: 1 }, { x: 3, y: 3 })).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 3, y: 2 },
      { x: 3, y: 3 },
    ]);
  });

  test("goes around a wall by the shortest way", () => {
    const from: Tile = { x: 0, y: 0 };
    const to: Tile = { x: 4, y: 0 };
    const path = findPath(wall, from, to);
    expect(path?.[0]).toEqual(from);
    expect(path?.at(-1)).toEqual(to);
    expect(path && crossesNoWall(wall, path)).toBe(true);
    expect(path && steps(path)).toBe(10);
  });

  test("returns nothing for a tile it cannot reach", () => {
    expect(findPath(closed, { x: 0, y: 0 }, { x: 4, y: 0 })).toBeNull();
  });

  test("returns nothing for a wall or a tile outside the town", () => {
    expect(findPath(wall, { x: 0, y: 0 }, { x: 2, y: 1 })).toBeNull();
    expect(findPath(wall, { x: 0, y: 0 }, { x: 5, y: 0 })).toBeNull();
    expect(findPath(wall, { x: 0, y: 0 }, { x: -1, y: 0 })).toBeNull();
  });

  test("is just the start when the target is the start", () => {
    expect(findPath(open, { x: 4, y: 3 }, { x: 4, y: 3 })).toEqual([{ x: 4, y: 3 }]);
  });

  test("the server accepts the path from the spawn into each room of the town", () => {
    for (const room of TOWN_MAP.regions.filter((region) => region.kind === "room")) {
      const inside = { x: room.x + room.width - 2, y: room.y + room.height - 2 };
      const path = findPath(TOWN_MAP, TOWN_MAP.spawn, inside);
      expect(path, room.name).not.toBeNull();
      if (path === null) continue;
      expect(regionAt(TOWN_MAP, inside)?.name).toBe(room.name);
      expect(rerouteMove({ current: standingAt(TOWN_MAP.spawn, 0), path, now: 0, map: TOWN_MAP }).ok, room.name).toBe(true);
    }
  });
});
