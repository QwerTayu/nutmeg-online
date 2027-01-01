import { workshopAt, withBuildings, standingAt, type MemberId, type MapId, type Motion, OUTDOOR, TOWN, type Tile, distance, mapOf, regionAt } from "@nutmeg/shared";
import { advance, arrive, botTiles } from "./bots";
import { describe, expect, test, vi } from "vitest";
import { SAVE_EVERY_MS, type StoredSpot, arrivalOf, clearRoute, savesSpot } from "./arrival";
import { Town } from "./town";

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));

test("図書館が建つ前の区画の全マス（扉を含む）から人を屋外の地面に戻す", () => {
  const map = mapOf(TOWN, TOWN.spawn.map);
  for (let y = 16; y <= 21; y++) for (let x = 35; x <= 40; x++) {
    const { spot } = arrivalOf(TOWN, stored("town", { x, y }));
    expect(spot.map).toBe(map.id);
    const tile = spot.tile;
    expect(map.walkable(tile)).toBe(true);
    expect(map.doors.map(d => d.tile)).not.toContainEqual(tile);
  }
});

test("工房が建つと、区画内の人と保存位置、区画を通る道を歩けるマスに戻す", () => {
  const town = withBuildings(TOWN, 0, [workshopAt({ members: 5, plot: 4, kind: "PJ", name: "例", color: "#123456" }, 0)]);
  const site = mapOf(town, OUTDOOR.id).lots.find(l => l.name === "工房 4")!;
  const tile = { x: 45, y: 30 };
  const outside = { x: 45, y: 29 };
  const person = { memberId: "1" as MemberId, name: "例", map: OUTDOOR.id, motion: standingAt(tile, 0) };
  expect(clearRoute(TOWN, town, [site], person, 100).motion.path).toEqual([outside]);
  expect(arrivalOf(town, stored(OUTDOOR.id, tile))).toEqual({ spot: { map: OUTDOOR.id, tile: outside }, byShip: false });
  expect(clearRoute(TOWN, town, [site], { ...person, motion: { ...person.motion, path: [outside, tile] } }, 50).motion.path).toEqual([outside]);
});

test("曲がり続けている間は間を空けて保存し、止まったときは必ず保存する", () => {
  const turn = [{ x: 1, y: 1 }, { x: 3, y: 2 }] as const, stop = [{ x: 1, y: 1 }] as const;
  expect(savesSpot(turn, 1000, 1000 + SAVE_EVERY_MS - 1)).toBe(false);
  expect(savesSpot(turn, 1000, 1000 + SAVE_EVERY_MS)).toBe(true);
  expect(savesSpot(stop, 1000, 1001)).toBe(true);
  // まだ 1 回も保存していない
  expect(savesSpot(turn, undefined, 1000)).toBe(true);
});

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
  test.each(OUTDOOR.doors)("$to.map の扉に残った人とボットを扉の前へ戻す", ({ tile }) => {
    const front = tile.x === 40 && tile.y === 18 ? { x: 41, y: 18 } : { x: tile.x, y: tile.y + 1 };
    expect(arrivalOf(TOWN, stored(OUTDOOR.id, tile))).toEqual({
      spot: { map: OUTDOOR.id, tile: front }, byShip: false,
    });
    const bots = arrive(1, 0, () => 0, [tile], TOWN);
    expect(botTiles(bots, 0)).toEqual([front]);
    const bot = bots[0]!;
    const stuck = { ...bot, presence: { ...bot.presence, motion: standingAt(tile, 0) } };
    const next = advance(stuck, 0, () => 0, TOWN);
    expect(botTiles([next.bot], 0)).toEqual([front]);
    expect(next.messages).toContainEqual(expect.objectContaining({ t: "moved" }));
  });

  const rooms = [...TOWN.maps.values()].filter(map => map.id !== OUTDOOR.id);
  test.each(rooms.flatMap(map => map.doors.map(({ tile }) => ({ map, tile }))))("$map.id の中の扉 $tile に残った人を、となりの床に立たせる", ({ map, tile }) => {
    const places = [[0, 0], [-0.375, 0], [0.375, 0], [0, -0.375]].map(([dx = 0, dy = 0]) => ({ x: tile.x + dx, y: tile.y + dy }));
    for (const place of places) {
      const { spot, byShip } = arrivalOf(TOWN, stored(map.id, place));
      expect(byShip).toBe(false);
      expect(spot.map).toBe(map.id);
      expect(map.walkable(spot.tile) && !map.doors.some(d => distance(d.tile, spot.tile) === 0)).toBe(true);
      expect(distance(spot.tile, tile)).toBe(1);
    }
  });

  test("市場が建つ前の区画（扉を含む）にいた人とボットを外の道に戻す", () => {
    for (let x = 24; x <= 33; x++) for (let y = 39; y <= 42; y++) {
      const { spot } = arrivalOf(TOWN, stored("town", { x, y }));
      expect(spot.map).toBe(OUTDOOR.id);
      const bots = arrive(1, 0, () => 0, [{ x, y }], TOWN);
      for (const tile of [spot.tile, botTiles(bots, 0)[0]!]) {
        expect(OUTDOOR.walkable(tile)).toBe(true);
        expect(OUTDOOR.doors.map(d => d.tile)).not.toContainEqual(tile);
      }
    }
  });

  test("闘技場の北に増えた1行の保存位置を歩けるマスに戻す", () => {
    for (let x = 14; x <= 22; x++) {
      const tile = { x, y: 1 };
      expect(OUTDOOR.walkable(tile)).toBe(false);
      const { spot } = arrivalOf(TOWN, stored("town", tile));
      expect(spot.map).toBe(OUTDOOR.id);
      expect(OUTDOOR.walkable(spot.tile)).toBe(true);
    }
  });

  test("闘技場の建つ前の区画にいた人を歩けるマスに戻す", () => {
    const tile = { x: 18, y: 5 };
    expect(OUTDOOR.walkable(tile)).toBe(false);
    const { spot } = arrivalOf(TOWN, stored("town", tile));
    expect(spot.map).toBe(OUTDOOR.id);
    expect(OUTDOOR.walkable(spot.tile)).toBe(true);
  });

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
    ["on a map the town no longer has", stored("missing", { x: 3, y: 3 })],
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

test("小数の停止位置に戻る", () => {
  const tile = { x: SPAWN.x + 0.1875, y: SPAWN.y - 0.125 };
  expect(arrivalOf(TOWN, stored("town", tile))).toEqual({ spot: { map: OUTDOOR.id, tile }, byShip: false });
});

test("古い工房の座標が机に重なれば、隣の椅子で再開する", () => {
  const town = withBuildings(TOWN, 0, [workshopAt({ members: 5, plot: 4, kind: "PJ", name: "例", color: "#123456" }, 0)]);
  const result = arrivalOf(town, stored("workshop-4", {x:3,y:4}));
  expect(result.byShip).toBe(false);
  expect(result.spot.map).toBe("workshop-4");
  expect(mapOf(town, result.spot.map).walkable(result.spot.tile)).toBe(true);
  expect(result.spot.tile).toEqual({x:4,y:4});
});

const shop = workshopAt({ members: 5, plot: 4, kind: "PJ", name: "例", color: "#123456" }, 0);
const inside = (map: string, tile: Tile) => ({ memberId: "1" as MemberId, name: "例", map: map as MapId, motion: standingAt(tile, 0) });

test.each([["belfry", { x: 4, y: 8 }], ["belfry-top", { x: 0, y: 0 }]] as const)("3 段に戻った町では、%s にいた人は船で着く", (map, tile) => {
  expect(arrivalOf(withBuildings(TOWN, 3, []), stored(map, tile))).toMatchObject({ spot: { map: OUTDOOR.id }, byShip: true });
  expect(arrivalOf(withBuildings(TOWN, 4, []), stored(map, tile))).toEqual({ spot: { map, tile }, byShip: false });
});

// 町の Durable Object のうち、建物を替えるところだけを動かす。工房 4 のある 4 段の町から、どちらもない町に替える。
function demolish(person: object, unsaved?: object) {
  let attachment: unknown = { presence: person, acceptedAt: 0, talk: [], unsaved };
  const sent: unknown[] = [], spots: unknown[] = [], kv = new Map<string, unknown>([["workshops", [shop]]]);
  const ws = { deserializeAttachment: () => attachment, serializeAttachment: (next: unknown) => { attachment = next; } };
  const town = Object.assign(Object.create(Town.prototype), {
    ctx: { storage: { kv: { get: (key: string) => kv.get(key), put: (key: string, value: unknown) => kv.set(key, value) } } },
    stage: 4, layout: withBuildings(TOWN, 4, [shop]),
    built: () => 0, openSockets: () => [ws],
    broadcast: (message: unknown) => sent.push(message),
    storeSpot: (_id: unknown, spot: unknown) => spots.push(spot),
  }) as { updateBuildings(shops: unknown[]): void };
  town.updateBuildings([]);
  return { town, sent, spots, attachment: () => attachment };
}
const walked = (map: string, path: Motion["path"], startedAt = 0) => ({ ...inside(map, path[0]), motion: { path, startedAt, speed: 4 } });

test.each([
  ["鐘楼の階段", inside("belfry", { x: 4, y: 8 }), { x: 17, y: 19 }],
  ["見晴らし台", inside("belfry-top", { x: 0, y: 0 }), { x: 17, y: 19 }],
  ["鐘楼の扉", inside(OUTDOOR.id, { x: 17, y: 18 }), { x: 17, y: 19 }],
  ["鐘楼の扉に体がかかるところ", inside(OUTDOOR.id, { x: 17, y: 18.625 }), { x: 17, y: 19 }],
  ["工房", inside("workshop-4", { x: 4, y: 4 }), { x: 47, y: 33 }],
  ["工房（入ってから歩いていない）", walked(OUTDOOR.id, [{ x: 46, y: 33 }, { x: 46, y: 32 }]), { x: 47, y: 33 }],
  ["鐘楼（入ってから歩いていない）", walked(OUTDOOR.id, [{ x: 17, y: 19 }, { x: 17, y: 18 }]), { x: 17, y: 19 }],
] as const)("なくなった%sにいる人を、つないだまま外の歩けるマスに出して知らせる", (_, person, tile) => {
  const { town, sent, spots, attachment } = demolish(person);
  const moved = { t: "moved", memberId: "1", map: OUTDOOR.id, motion: expect.objectContaining({ path: [tile] }) };
  expect(sent).toContainEqual(moved);
  expect(spots).toEqual([{ map: OUTDOOR.id, tile }]);
  expect(attachment()).toMatchObject({ presence: { map: OUTDOOR.id, motion: { path: [tile] } } });
  expect(OUTDOOR.walkable(tile)).toBe(true);
  // 2 回目は、もう動かさない。
  sent.length = 0;
  town.updateBuildings([]);
  expect(sent).toEqual([]);
});

test("なくなった工房から出て、まだ歩いていない人は、出たところに立たせて知らせる", () => {
  const exit = mapOf(withBuildings(TOWN, 4, [shop]), "workshop-4" as MapId).doors[0]!;
  const { sent, spots, attachment } = demolish(walked("workshop-4", [{ x: exit.tile.x, y: exit.tile.y - 1 }, exit.tile]));
  expect(sent).toContainEqual(expect.objectContaining({ t: "moved", map: OUTDOOR.id, motion: expect.objectContaining({ path: [exit.to.tile] }) }));
  expect(spots).toEqual([exit.to]);
  expect(attachment()).toMatchObject({ presence: { map: OUTDOOR.id } });
});

test("なくなる工房の扉へ歩いている途中の人は、そのまま歩かせ、保存する行き先だけを外にする", () => {
  const person = walked(OUTDOOR.id, [{ x: 46, y: 36 }, { x: 46, y: 32 }], Date.now());
  const { sent, spots, attachment } = demolish(person, { map: "workshop-4", tile: { x: 9, y: 6 } });
  expect(sent).toEqual([{ t: "workshops", workshops: [] }]);
  expect(spots).toEqual([{ map: OUTDOOR.id, tile: { x: 46, y: 32 } }]);
  expect(attachment()).toMatchObject({ presence: person, unsaved: undefined });
});
