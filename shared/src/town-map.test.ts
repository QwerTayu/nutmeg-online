import { arenaLevel } from "./arena";
import { tables } from "./tavern";
import { describe, expect, test } from "vitest";
import { MAX_PATH_TILES, type Tile, rerouteMove, standingAt } from "./motion";
import { OUTDOOR, TOWN, TOWN_JSON } from "./town";
import { type MapId, type Spot, type TownMap, withBuildings, holds, mapOf, parseTown, regionAt, tilesIn } from "./town-map";

const STEPS: readonly Tile[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];
const OFFICE = mapOf(TOWN, "harbor-office" as MapId);
const key = ({ map, tile }: Spot) => `${map}:${tile.x},${tile.y}`;

function walkableTiles(map: TownMap): Tile[] {
  return tilesIn({ x: 0, y: 0, width: map.width, height: map.height }).filter(map.walkable);
}

// from から、同じマップの歩けるマスへの歩数。届かないマスは入らない。
function stepsFrom(map: TownMap, from: Tile): Map<string, number> {
  const steps = new Map([[`${from.x},${from.y}`, 0]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const tile = queue[head] ?? from;
    const n = steps.get(`${tile.x},${tile.y}`) ?? 0;
    for (const step of STEPS) {
      const next = { x: tile.x + step.x, y: tile.y + step.y };
      const k = `${next.x},${next.y}`;
      if (!map.walkable(next) || steps.has(k)) continue;
      steps.set(k, n + 1);
      queue.push(next);
    }
  }
  return steps;
}

// 出発点から、扉をくぐって行けるマス（マップをまたぐ）。
function reachableFromSpawn(town = TOWN): Set<string> {
  const seen = new Set<string>();
  const queue: Spot[] = [TOWN.spawn];
  for (let head = 0; head < queue.length; head++) {
    const spot = queue[head] ?? TOWN.spawn;
    if (seen.has(key(spot))) continue;
    seen.add(key(spot));
    const map = mapOf(town, spot.map);
    const door = map.doors.find((d) => d.tile.x === spot.tile.x && d.tile.y === spot.tile.y);
    if (door !== undefined) queue.push(door.to);
    for (const step of STEPS) {
      const tile = { x: spot.tile.x + step.x, y: spot.tile.y + step.y };
      if (map.walkable(tile)) queue.push({ map: spot.map, tile });
    }
  }
  return seen;
}

const rawTown = (): Record<string, any> => JSON.parse(JSON.stringify(TOWN_JSON));
const layerOf = (raw: Record<string, any>, name: string) => raw.layers.find((layer: { name: string }) => layer.name === name);
const objectOf = (raw: Record<string, any>, layer: string, name: string) =>
  layerOf(raw, layer).objects.find((o: { name: string }) => o.name === name);

describe("the town (assets/maps)", () => {
  test("is a 50 by 50 harbour, with the harbour office inside as its own small map", () => {
    expect(OUTDOOR.id).toBe("town");
    expect([OUTDOOR.width, OUTDOOR.height]).toEqual([50, 50]);
    expect([OFFICE.width, OFFICE.height]).toEqual([7, 11]);
  });

  test("gives every area its own BGM name, and the harbour office one of its own", () => {
    const bgms = (map: TownMap) => Object.fromEntries(map.regions.map((region) => [region.name, region.bgm]));
    expect(bgms(OUTDOOR)).toEqual({ 丘: "hill", 広場: "plaza", 工房通り: "workshops", 船着場: "pier", 市場通り: "market", 岬: "cape" });
    expect(bgms(OFFICE)).toEqual({ 港の案内所: "harbor-office" });
  });

  test.each<[string, MapId, Tile, string, string]>([
    ["the pier where the ship lands", "town" as MapId, { x: 12, y: 36 }, "船着場", "pier"],
    ["the plaza in front of the bell tower", "town" as MapId, { x: 20, y: 21 }, "広場", "plaza"],
    ["the market street in front of the harbour office", "town" as MapId, { x: 26, y: 36 }, "市場通り", "market"],
    ["the workshop street", "town" as MapId, { x: 43, y: 20 }, "工房通り", "workshops"],
    ["the road on the hill", "town" as MapId, { x: 10, y: 12 }, "丘", "hill"],
    ["the lighthouse site on the cape", "town" as MapId, { x: 44, y: 45 }, "岬", "cape"],
    ["inside the harbour office", "harbor-office" as MapId, { x: 3, y: 5 }, "港の案内所", "harbor-office"],
  ])("names the area and the BGM by the tile you stand on: %s", (_, map, tile, name, bgm) => {
    expect(mapOf(TOWN, map).walkable(tile)).toBe(true);
    expect(regionAt(mapOf(TOWN, map), tile)).toMatchObject({ name, bgm });
  });

  // 3D の町では、丘が 2 マス分高い（client/src/town3d-world/relief.ts）。
  test("joins the hill to the road below only by the stairs", () => {
    const below = Array.from({ length: 50 }, (_, x) => x).filter((x) => OUTDOOR.walkable({ x, y: 11 }));
    expect(below).toEqual([26, 27]);
    for (const y of [8, 9, 10, 11]) expect([25, 26, 27, 28].map((x) => OUTDOOR.walkable({ x, y }))).toEqual([false, true, true, false]);
    for (const tile of [{ x: 1, y: 1 }, { x: 24, y: 10 }, { x: 48, y: 10 }]) expect(reachableFromSpawn().has(key({ map: OUTDOOR.id, tile }))).toBe(true);
  });

  test("lands newcomers on the pier, next to where the ship berths on the water", () => {
    expect(TOWN.spawn.map).toBe(OUTDOOR.id);
    expect(OUTDOOR.walkable(TOWN.spawn.tile)).toBe(true);
    expect(regionAt(OUTDOOR, TOWN.spawn.tile).name).toBe("船着場");
    expect(tilesIn(TOWN.berth).filter(OUTDOOR.walkable)).toEqual([]);
    const gap = Math.max(TOWN.berth.x - TOWN.spawn.tile.x, TOWN.spawn.tile.x - (TOWN.berth.x + TOWN.berth.width - 1));
    expect(gap).toBeLessThanOrEqual(3);
  });

  test("has the harbour office built, and reserves workshop sites", () => {
    expect(OUTDOOR.lots.filter((lot) => lot.built).map((lot) => lot.name)).toEqual(expect.arrayContaining(["港の案内所", "酒場", "円形闘技場", "図書館", "市場・商館"]));
    expect(OUTDOOR.lots.filter((lot) => !lot.built).map((lot) => lot.name)).toEqual(
      expect.arrayContaining(["灯台", "学舎", "住宅街", "評議会の館・石碑", "総督府", "星見の塔"]),
    );
    expect(OUTDOOR.lots.filter((lot) => /^工房 \d$/.test(lot.name))).toHaveLength(9);
    for (const lot of OUTDOOR.lots.filter(l => !l.built)) {
      for (const tile of tilesIn(lot)) expect(OUTDOOR.walkable(tile), lot.name).toBe(true);
    }
  });

  test.each([[3, false], [4, true]] as const)("%i 段の町に鐘楼の中の地図があるか: %s", (stage, has) => {
    const { maps } = withBuildings(TOWN, stage, []);
    expect(["belfry", "belfry-top"].map(id => maps.has(id as MapId))).toEqual([has, has]);
  });

  test("外と中の扉が一対一で対応し、どちらの扉の前にも立てる", () => {
    const town = withBuildings(TOWN, 4, []);
    const outside = mapOf(town, OUTDOOR.id), reached = reachableFromSpawn(town);
    const exits = [...town.maps.values()].flatMap(m => m.doors.filter(d => d.to.map === outside.id));
    const paired = new Set();
    const adjacent = (a: Tile, b: Tile) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
    for (const door of outside.doors) {
      const room = mapOf(town, door.to.map);
      const matches = room.doors.filter(d => d.to.map === outside.id && adjacent(d.tile, door.to.tile));
      expect(matches, room.id).toHaveLength(1);
      const exit = matches[0]!;
      expect(adjacent(exit.to.tile, door.tile)).toBe(true);
      paired.add(exit);
      for (const spot of [door.to, exit.to]) {
        const map = mapOf(town, spot.map);
        expect(reached.has(key(spot))).toBe(true);
        expect(map.walkable(spot.tile)).toBe(true);
        expect(map.doors.map(d => d.tile)).not.toContainEqual(spot.tile);
      }
    }
    expect(paired.size).toBe(outside.doors.length);
    expect(paired.size).toBe(exits.length);
  });

  test("桟橋から図書館の扉まで歩け、中の全ての床から外に戻れる", () => {
    const door = OUTDOOR.doors.find(d => d.to.map === "library")!;
    expect(door.tile).toEqual({ x: 38, y: 21 });
    const steps = stepsFrom(OUTDOOR, TOWN.spawn.tile);
    expect(steps.has("38,22")).toBe(true);
    expect(steps.has("38,21")).toBe(true);
    const hall = mapOf(TOWN, door.to.map);
    expect(regionAt(hall, door.to.tile)).toMatchObject({ name: "図書館", bgm: "library" });
    expect(hall.doors).toEqual([
      { tile: { x: 8, y: 10 }, to: { map: OUTDOOR.id, tile: { x: 38, y: 22 } } },
      { tile: { x: 15, y: 6 }, to: { map: OUTDOOR.id, tile: { x: 41, y: 18 } } },
    ]);
    expect(stepsFrom(hall, door.to.tile).size).toBe(walkableTiles(hall).length);
  });

  test("酒場の入口から全卓の四方とカウンター前に届く", () => {
    const door = OUTDOOR.doors.find(d => d.to.map === "tavern")!;
    const hall = mapOf(TOWN, door.to.map);
    expect(hall.doors[0]?.to).toEqual({ map: OUTDOOR.id, tile: { x: door.tile.x, y: door.tile.y + 1 } });
    const steps = stepsFrom(hall, door.to.tile);
    expect(tables).toHaveLength(10);
    for (const [x,y] of tables) {
      expect(hall.walkable({x,y})).toBe(false);
      for (const d of STEPS) expect(steps.has(`${x+d.x},${y+d.y}`)).toBe(true);
    }
    expect(steps.has("15,5")).toBe(true);
  });

  test("桟橋から市場の扉の前へ行け、中のすべての床から外に戻れる", () => {
    const door = OUTDOOR.doors.find(d => d.to.map === "market")!;
    expect(door.tile).toEqual({ x: 28, y: 42 });
    expect(stepsFrom(OUTDOOR, TOWN.spawn.tile).has("28,43")).toBe(true);
    const room = mapOf(TOWN, door.to.map);
    expect(regionAt(room, door.to.tile)).toMatchObject({ name: "市場・商館", bgm: "market" });
    expect(room.doors).toEqual([
      { tile: { x: 8, y: 8 }, to: { map: OUTDOOR.id, tile: { x: 28, y: 43 } } },
      { tile: { x: 4, y: 8 }, to: { map: OUTDOOR.id, tile: { x: 25, y: 43 } } },
      { tile: { x: 11, y: 8 }, to: { map: OUTDOOR.id, tile: { x: 31, y: 43 } } },
    ]);
    expect(stepsFrom(room, door.to.tile).size).toBe(walkableTiles(room).length);
  });

  test("円形闘技場の門の前から石段へ行け、門をくぐると中のどの床にも行ける", () => {
    const door = OUTDOOR.doors.find(d => d.to.map === "arena")!;
    const front = { x: 18, y: 10 };
    expect(door.tile).toEqual({ x: 18, y: 9 });
    expect(door.to.tile).toEqual({ x: 10, y: 19 });
    expect(OUTDOOR.walkable(front)).toBe(true);
    const steps = stepsFrom(OUTDOOR, front);
    expect(OUTDOOR.lots.find(lot => lot.name === "円形闘技場")).toMatchObject({ x: 14, y: 1, width: 9, height: 9 });
    for (const x of [13, 23]) expect(steps.has(`${x},1`)).toBe(true);
    expect(steps.has("18,9")).toBe(true);
    expect(steps.has("26,8")).toBe(true);
    const arena = mapOf(TOWN, door.to.map);
    expect([arena.width, arena.height]).toEqual([21, 21]);
    expect(regionAt(arena, door.to.tile)).toMatchObject({ name: "円形闘技場", bgm: "hill" });
    expect(arena.doors).toEqual([{ tile: { x: 10, y: 20 }, to: { map: OUTDOOR.id, tile: front } }]);
    expect(stepsFrom(arena, door.to.tile).size).toBe(walkableTiles(arena).length);
  });

  test("円形闘技場で一歩で上れる高さは 10 ボクセルまで。輪の角を斜めに越えるときだけ 2 段（16 ボクセル）まで", () => {
    const arena = mapOf(TOWN, "arena" as MapId);
    for (const { x, y } of walkableTiles(arena)) {
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        if (arena.walkable({ x: x + dx, y: y + dy }))
          expect(Math.abs(arenaLevel(x, y) - arenaLevel(x + dx, y + dy)), `(${x}, ${y}) と (${x + dx}, ${y + dy})`).toBeLessThanOrEqual(dx !== 0 && dy !== 0 ? 16 : 10);
      }
    }
  });

  test("leads through the harbour office door inside, and back out to the tile in front of the door", () => {
    const office = OUTDOOR.lots.find((lot) => lot.name === "港の案内所");
    const [door] = OUTDOOR.doors;
    expect(OUTDOOR.doors).toHaveLength(8);
    expect(office !== undefined && door !== undefined && holds(office, door.tile)).toBe(true);
    expect(door?.to.map).toBe(OFFICE.id);
    const [exit] = OFFICE.doors;
    expect(exit?.to).toEqual({ map: OUTDOOR.id, tile: { x: door?.tile.x, y: (door?.tile.y ?? 0) + 1 } });
    // 中に入ったところは、外へ出る扉のすぐ上。
    expect(door?.to.tile).toEqual({ x: exit?.tile.x, y: (exit?.tile.y ?? 0) - 1 });
  });

  // 画面もサーバーも、同じ walkable で道を作り・確かめるので、鐘楼とモニターの上を丸が歩かない。
  test("keeps people off the tiles under the bell tower and the monitor, which stand in the plaza", () => {
    for (const [name, rect] of Object.entries(TOWN.structures)) {
      const under = tilesIn(rect);
      expect(under.length, name).toBeGreaterThan(0);
      expect(under.filter(OUTDOOR.walkable), name).toEqual([]);
      expect(under.every((tile) => regionAt(OUTDOOR, tile).name === "広場"), name).toBe(true);
    }
  });

  test("lets the server refuse a walk onto the bell tower from the tile below it", () => {
    const { tower } = TOWN.structures;
    const below = { x: tower.x, y: tower.y + tower.height };
    const onTower = { x: tower.x, y: tower.y + tower.height - 1 };
    expect(OUTDOOR.walkable(below)).toBe(true);
    expect(rerouteMove({ current: standingAt(below, 0), path: [below, onTower], now: 0, map: OUTDOOR })).toEqual({
      ok: false,
      reason: "blocked",
    });
  });

  test("lets you walk from the pier to every walkable tile of every map, going through doors", () => {
    const tower = { x: 17, y: 18 };
    expect(mapOf(withBuildings(TOWN, 3, []), OUTDOOR.id).walkable(tower)).toBe(false);
    const town = withBuildings(TOWN, 4, []);
    expect(mapOf(town, OUTDOOR.id).walkable(tower)).toBe(true);
    const reached = reachableFromSpawn(town);
    const all = [...town.maps.values()].flatMap((map) => walkableTiles(map).map((tile) => key({ map: map.id, tile })));
    expect(all.filter((k) => !reached.has(k))).toEqual([]);
  });

  // 画面は今いるマスから道を作り、サーバーは今の道の 1 マスをつないで受ける。いちばん長い道でも上限に収まる。
  test("keeps the longest walk between two tiles of a map under the server's path cap", () => {
    for (const map of TOWN.maps.values()) {
      let longest = 0;
      for (const from of walkableTiles(map)) longest = Math.max(longest, ...stepsFrom(map, from).values());
      expect(longest + 2, map.id).toBeLessThanOrEqual(MAX_PATH_TILES);
    }
  });

  test("treats tiles outside a map as not walkable", () => {
    for (const map of TOWN.maps.values()) {
      for (const tile of [
        { x: -1, y: 5 },
        { x: 5, y: -1 },
        { x: map.width, y: 5 },
        { x: 5, y: map.height },
      ]) {
        expect(map.walkable(tile), `${map.id} ${JSON.stringify(tile)}`).toBe(false);
      }
    }
  });
});

describe("parseTown", () => {
  test("reads the same town from the Tiled JSON each time", () => {
    const again = parseTown(rawTown());
    for (const map of TOWN.maps.values()) {
      const read = mapOf(again, map.id);
      expect(walkableTiles(read)).toEqual(walkableTiles(map));
      expect({ ...read, walkable: undefined }).toEqual({ ...map, walkable: undefined });
    }
    expect({ ...again, maps: undefined }).toEqual({ ...TOWN, maps: undefined });
  });

  test("ignores Tiled's flip flags when it reads a wall", () => {
    const raw = rawTown();
    const corner = { x: 0, y: 0 };
    expect(OUTDOOR.walkable(corner)).toBe(false);
    raw.town.layers[0].data[0] = (raw.town.layers[0].data[0] | 0x80000000) >>> 0;
    expect(mapOf(parseTown(raw), OUTDOOR.id).walkable(corner)).toBe(false);
  });

  test("rejects what is not a map", () => {
    expect(() => parseTown({ town: [] })).toThrow(/町の地図/);
  });

  const { x: sx, y: sy } = TOWN.spawn.tile;
  const [officeDoor] = OUTDOOR.doors;
  test.each<[string, (raw: Record<string, any>) => void]>([
    ["an infinite map", ({ town }) => void (town.infinite = true)],
    ["a tile layer of the wrong size", ({ town }) => void town.layers[0].data.pop()],
    ["a tile layer in base64", ({ town }) => void (town.layers[0].encoding = "base64")],
    ["a tileset in another file", ({ town }) => void (town.tilesets[0] = { firstgid: 1, source: "town.tsj" })],
    ["no regions layer", ({ town }) => void (layerOf(town, "regions").name = "areas")],
    ["a region without a BGM", ({ town }) => void (layerOf(town, "regions").objects[0].properties = [])],
    ["a region off the grid", ({ town }) => void (layerOf(town, "regions").objects[0].x += 5)],
    ["a region that is not a rectangle", ({ town }) => void (layerOf(town, "regions").objects[0].ellipse = true)],
    ["regions that overlap", ({ town }) => void (layerOf(town, "regions").objects[1].y -= 32)],
    ["a walkable tile outside every region", ({ town }) => void layerOf(town, "regions").objects.pop()],
    ["no spawn", ({ town }) => void (layerOf(town, "points").objects = layerOf(town, "points").objects.filter((o: any) => o.name !== "spawn"))],
    ["a spawn on a wall", ({ town }) => void Object.assign(objectOf(town, "points", "spawn"), { x: 16, y: 16 })],
    ["a spawn on a door", ({ town }) => void Object.assign(objectOf(town, "points", "spawn"), { x: (officeDoor?.tile.x ?? 0) * 32 + 16, y: (officeDoor?.tile.y ?? 0) * 32 + 16 })],
    ["a second spawn inside a building", (raw) => void raw["harbor-office"].layers.push({ ...layerOf(raw.town, "points"), objects: [{ ...objectOf(raw.town, "points", "spawn"), x: 48, y: 48 }] })],
    ["no layout version", ({ town }) => void delete town.properties],
    ["a berth on land", ({ town }) => void Object.assign(objectOf(town, "points", "berth"), { x: sx * 32, y: sy * 32 })],
    ["no structures layer", ({ town }) => void (layerOf(town, "structures").name = "things")],
    ["no monitor", ({ town }) => void (layerOf(town, "structures").objects = layerOf(town, "structures").objects.filter((o: any) => o.name !== "monitor"))],
    ["two bell towers", ({ town }) => void layerOf(town, "structures").objects.push({ ...objectOf(town, "structures", "tower"), id: 99 })],
    ["an unknown structure", ({ town }) => void (objectOf(town, "structures", "tower").name = "fountain")],
    ["a structure off the grid", ({ town }) => void (objectOf(town, "structures", "tower").x += 5)],
    ["a structure over the spawn", ({ town }) => void Object.assign(objectOf(town, "structures", "tower"), { x: sx * 32, y: sy * 32 })],
    ["a door to a map that does not exist", ({ town }) => void (layerOf(town, "doors").objects[0].properties[0].value = "missing")],
    ["a door that leads onto a wall", (raw) => void (layerOf(raw.town, "doors").objects[0].properties[2].value = 0)],
    ["a door that leads onto another door", (raw) => void (layerOf(raw.town, "doors").objects[0].properties[2].value = OFFICE.height - 1)],
    ["a door bigger than a tile", ({ town }) => void (layerOf(town, "doors").objects[0].width = 64)],
    ["a door on a wall", ({ town }) => void (layerOf(town, "doors").objects[0].y -= 32)],
    ["a built lot without a door", ({ town }) => void (layerOf(town, "doors").objects = [])],
    ["a door on a lot that is not built yet", ({ town }) => void (objectOf(town, "lots", "港の案内所").properties[0].value = false)],
    ["a lot that does not say whether it is built", ({ town }) => void (objectOf(town, "lots", "酒場").properties = [])],
  ])("rejects %s", (_, spoil) => {
    const raw = rawTown();
    spoil(raw);
    expect(() => parseTown(raw)).toThrow(/町の地図/);
  });
});

describe("regionAt", () => {
  const map: TownMap = {
    id: "test" as MapId,
    width: 10,
    height: 10,
    walkable: () => true,
    doors: [],
    lots: [],
    regions: [
      { name: "広場", bgm: "plaza", x: 2, y: 2, width: 3, height: 2 },
      { name: "部屋", bgm: "room", x: 5, y: 2, width: 2, height: 2 },
    ],
  };

  test("is the region whose rectangle holds the tile, edges included", () => {
    expect(regionAt(map, { x: 2, y: 2 }).name).toBe("広場");
    expect(regionAt(map, { x: 4, y: 3 }).name).toBe("広場");
    expect(regionAt(map, { x: 5, y: 2 }).name).toBe("部屋");
    expect(regionAt(map, { x: 6, y: 3 }).bgm).toBe("room");
  });

  // 地図を読むときに、歩けるマスはどれも区画に入ることを確かめてあるので、区画のないマスに人が立つことはない。
  test("throws for a tile outside every region", () => {
    expect(() => regionAt(map, { x: 7, y: 2 })).toThrow(/区画/);
  });
});
