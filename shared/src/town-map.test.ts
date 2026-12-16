import { describe, expect, test } from "vitest";
import townJson from "../../assets/maps/town.json";
import { MAX_PATH_TILES, type Tile } from "./motion";
import { TOWN_MAP } from "./town";
import { type Region, type TownMap, parseTownMap, regionAt } from "./town-map";

const STEPS: readonly Tile[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

function walkableTiles(map: TownMap): Tile[] {
  const tiles: Tile[] = [];
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (map.walkable({ x, y })) tiles.push({ x, y });
  return tiles;
}

// from から歩けるマスへの歩数。届かないマスは入らない。
function stepsFrom(map: TownMap, from: Tile): Map<string, number> {
  const steps = new Map([[`${from.x},${from.y}`, 0]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head] ?? from;
    const n = steps.get(`${tile.x},${tile.y}`) ?? 0;
    for (const step of STEPS) {
      const next = { x: tile.x + step.x, y: tile.y + step.y };
      const key = `${next.x},${next.y}`;
      if (!map.walkable(next) || steps.has(key)) continue;
      steps.set(key, n + 1);
      queue.push(next);
    }
  }
  return steps;
}

function edgeTiles({ x, y, width, height }: Region): Tile[] {
  const tiles: Tile[] = [];
  for (let i = x; i < x + width; i++) tiles.push({ x: i, y }, { x: i, y: y + height - 1 });
  for (let j = y + 1; j < y + height - 1; j++) tiles.push({ x, y: j }, { x: x + width - 1, y: j });
  return tiles;
}

const rawTown = (): Record<string, any> => JSON.parse(JSON.stringify(townJson));

describe("the town map (assets/maps/town.json)", () => {
  test("is 40 by 30 tiles", () => {
    expect([TOWN_MAP.width, TOWN_MAP.height]).toEqual([40, 30]);
  });

  test("has a plaza, two rooms and streets", () => {
    const kinds = Object.fromEntries(TOWN_MAP.regions.map((region) => [region.name, region.kind]));
    expect(kinds).toEqual({ 広場: "plaza", 部屋A: "room", 部屋B: "room", 通り: "street" });
  });

  test("stands newcomers on a walkable tile in the plaza", () => {
    expect(TOWN_MAP.walkable(TOWN_MAP.spawn)).toBe(true);
    expect(regionAt(TOWN_MAP, TOWN_MAP.spawn)?.kind).toBe("plaza");
  });

  test("walls each room in, with a doorway", () => {
    for (const room of TOWN_MAP.regions.filter((region) => region.kind === "room")) {
      const edge = edgeTiles(room);
      const corners = [
        { x: room.x, y: room.y },
        { x: room.x + room.width - 1, y: room.y + room.height - 1 },
      ];
      expect(corners.map((tile) => TOWN_MAP.walkable(tile)), room.name).toEqual([false, false]);
      expect(edge.filter((tile) => TOWN_MAP.walkable(tile)).length, room.name).toBeGreaterThan(0);
      expect(edge.filter((tile) => !TOWN_MAP.walkable(tile)).length, room.name).toBeGreaterThan(edge.length / 2);
    }
  });

  test("treats tiles outside the town as not walkable", () => {
    for (const tile of [
      { x: -1, y: 5 },
      { x: 5, y: -1 },
      { x: TOWN_MAP.width, y: 5 },
      { x: 5, y: TOWN_MAP.height },
    ]) {
      expect(TOWN_MAP.walkable(tile), JSON.stringify(tile)).toBe(false);
    }
  });

  test("lets you walk from the spawn to every walkable tile", () => {
    const reached = stepsFrom(TOWN_MAP, TOWN_MAP.spawn);
    const unreached = walkableTiles(TOWN_MAP).filter((tile) => !reached.has(`${tile.x},${tile.y}`));
    expect(unreached).toEqual([]);
  });

  // 画面は今いるマスから道を作り、サーバーは今の道の 1 マスをつないで受ける。いちばん長い道でも上限に収まる。
  test("keeps the longest walk between two tiles under the server's path cap", () => {
    let longest = 0;
    for (const from of walkableTiles(TOWN_MAP)) longest = Math.max(longest, ...stepsFrom(TOWN_MAP, from).values());
    expect(longest + 2).toBeLessThanOrEqual(MAX_PATH_TILES);
  });
});

describe("parseTownMap", () => {
  test("reads the same map from the Tiled JSON each time", () => {
    const again = parseTownMap(rawTown());
    expect(walkableTiles(again)).toEqual(walkableTiles(TOWN_MAP));
    expect(again.regions).toEqual(TOWN_MAP.regions);
    expect(again.spawn).toEqual(TOWN_MAP.spawn);
  });

  test("ignores Tiled's flip flags when it reads a wall", () => {
    const raw = rawTown();
    const corner = { x: 0, y: 0 };
    expect(TOWN_MAP.walkable(corner)).toBe(false);
    raw.layers[0].data[0] = (raw.layers[0].data[0] | 0x80000000) >>> 0;
    expect(parseTownMap(raw).walkable(corner)).toBe(false);
  });

  test("rejects what is not a map", () => {
    expect(() => parseTownMap([])).toThrow(/町の地図/);
  });

  test.each<[string, (raw: Record<string, any>) => void]>([
    ["an infinite map", (raw) => void (raw.infinite = true)],
    ["a tile layer of the wrong size", (raw) => void raw.layers[0].data.pop()],
    ["a tile layer in base64", (raw) => void (raw.layers[0].encoding = "base64")],
    ["a tileset in another file", (raw) => void (raw.tilesets[0] = { firstgid: 1, source: "town.tsj" })],
    ["no regions layer", (raw) => void (raw.layers[1].name = "areas")],
    ["a region without a kind", (raw) => void (raw.layers[1].objects[0].properties = [])],
    ["a region of an unknown kind", (raw) => void (raw.layers[1].objects[0].properties[0].value = "park")],
    ["a region off the grid", (raw) => void (raw.layers[1].objects[0].x += 5)],
    ["a region that is not a rectangle", (raw) => void (raw.layers[1].objects[0].ellipse = true)],
    ["no spawn", (raw) => void (raw.layers[2].objects = [])],
    ["a spawn on a wall", (raw) => void Object.assign(raw.layers[2].objects[0], { x: 16, y: 16 })],
  ])("rejects %s", (_, spoil) => {
    const raw = rawTown();
    spoil(raw);
    expect(() => parseTownMap(raw)).toThrow(/町の地図/);
  });
});

describe("regionAt", () => {
  const map: TownMap = {
    width: 10,
    height: 10,
    spawn: { x: 0, y: 0 },
    walkable: () => true,
    regions: [
      { name: "広場", kind: "plaza", x: 2, y: 2, width: 3, height: 2 },
      { name: "部屋", kind: "room", x: 5, y: 2, width: 2, height: 2 },
    ],
  };

  test("is the region whose rectangle holds the tile, edges included", () => {
    expect(regionAt(map, { x: 2, y: 2 })?.name).toBe("広場");
    expect(regionAt(map, { x: 4, y: 3 })?.name).toBe("広場");
    expect(regionAt(map, { x: 5, y: 2 })?.name).toBe("部屋");
    expect(regionAt(map, { x: 6, y: 3 })?.name).toBe("部屋");
  });

  test("is null outside every region", () => {
    expect(regionAt(map, { x: 1, y: 2 })).toBeNull();
    expect(regionAt(map, { x: 2, y: 4 })).toBeNull();
    expect(regionAt(map, { x: 7, y: 2 })).toBeNull();
  });

  test("finds the rooms of the real town", () => {
    for (const room of TOWN_MAP.regions.filter((region) => region.kind === "room")) {
      const inside = { x: room.x + 1, y: room.y + 1 };
      expect(regionAt(TOWN_MAP, inside)).toEqual(room);
    }
  });
});
