import { describe, expect, test } from "vitest";
import townJson from "../../assets/maps/town.json";
import { MAX_PATH_TILES, type Tile, rerouteMove, standingAt } from "./motion";
import { TOWN_MAP } from "./town";
import { type Region, type TileRect, type TownMap, parseTownMap, regionAt } from "./town-map";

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

function tilesIn({ x, y, width, height }: TileRect): Tile[] {
  return Array.from({ length: width * height }, (_, i) => ({ x: x + (i % width), y: y + Math.floor(i / width) }));
}

function edgeTiles({ x, y, width, height }: Region): Tile[] {
  const tiles: Tile[] = [];
  for (let i = x; i < x + width; i++) tiles.push({ x: i, y }, { x: i, y: y + height - 1 });
  for (let j = y + 1; j < y + height - 1; j++) tiles.push({ x, y: j }, { x: x + width - 1, y: j });
  return tiles;
}

const rawTown = (): Record<string, any> => JSON.parse(JSON.stringify(townJson));

describe("the town map (assets/maps/town.json)", () => {
  test("is 50 by 50 tiles", () => {
    expect([TOWN_MAP.width, TOWN_MAP.height]).toEqual([50, 50]);
  });

  test("has the harbour's areas", () => {
    const kinds = Object.fromEntries(TOWN_MAP.regions.map((region) => [region.name, region.kind]));
    expect(kinds).toEqual({ 丘: "street", 広場: "plaza", 工房通り: "street", 船着場: "street", 市場通り: "street", 岬: "street" });
  });

  test("stands newcomers on a walkable tile of the pier", () => {
    expect(TOWN_MAP.walkable(TOWN_MAP.spawn)).toBe(true);
    expect(regionAt(TOWN_MAP, TOWN_MAP.spawn)?.name).toBe("船着場");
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

  // 画面もサーバーも、同じ TOWN_MAP.walkable で道を作り・確かめるので、時計塔とモニターの上を丸が歩かない。
  test("keeps people off the tiles under the clock tower and the monitor, which stand in the plaza", () => {
    for (const [name, rect] of Object.entries(TOWN_MAP.structures)) {
      const under = tilesIn(rect);
      expect(under.length, name).toBeGreaterThan(0);
      expect(under.filter((tile) => TOWN_MAP.walkable(tile)), name).toEqual([]);
      expect(under.every((tile) => regionAt(TOWN_MAP, tile)?.kind === "plaza"), name).toBe(true);
    }
  });

  test("lets the server refuse a walk onto the clock tower from the tile below it", () => {
    const { tower } = TOWN_MAP.structures;
    const below = { x: tower.x, y: tower.y + tower.height };
    const onTower = { x: tower.x, y: tower.y + tower.height - 1 };
    expect(TOWN_MAP.walkable(below)).toBe(true);
    expect(rerouteMove({ current: standingAt(below, 0), path: [below, onTower], now: 0, map: TOWN_MAP })).toEqual({
      ok: false,
      reason: "blocked",
    });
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
    expect(again.structures).toEqual(TOWN_MAP.structures);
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
    ["no structures layer", (raw) => void (raw.layers[3].name = "things")],
    ["no monitor", (raw) => void (raw.layers[3].objects = raw.layers[3].objects.filter((o: { name: string }) => o.name !== "monitor"))],
    ["two clock towers", (raw) => void raw.layers[3].objects.push({ ...raw.layers[3].objects[0], id: 99 })],
    ["an unknown structure", (raw) => void (raw.layers[3].objects[0].name = "fountain")],
    ["a structure off the grid", (raw) => void (raw.layers[3].objects[0].x += 5)],
    ["a structure over the spawn", (raw) => void Object.assign(raw.layers[3].objects[0], { x: TOWN_MAP.spawn.x * 32, y: TOWN_MAP.spawn.y * 32 })],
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
    structures: { tower: { x: 8, y: 8, width: 1, height: 1 }, monitor: { x: 9, y: 8, width: 1, height: 1 } },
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
