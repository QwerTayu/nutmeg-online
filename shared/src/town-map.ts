import type { Workshop } from "./growth";
import type { Tile } from "./motion";

// このファイルは値を import しない。確かめるスクリプト（scripts/）が、node でそのまま読むため。

// マップの ID。工房は区画の番号から作る。屋外の港町は town、建物の中はその建物のもの（harbor-office など）。assets/maps/<ID>.json がそのマップ。
export type MapId = string & { readonly __brand: "MapId" };

// マスで持つ四角。x, y が左上のマスで、width, height がマスの数。
export type TileRect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

// マップの上のマス。
export type Spot = { readonly map: MapId; readonly tile: Tile };

// 区画。屋外は船着場・広場・市場通りなど、建物の中はマップ 1 枚で 1 つ。bgm は、そこで流す曲の名前（段階 7 では鳴らさない）。
// 同じ区画を、いくつかの四角に分けて置くことがある。歩けるマスは、どれも区画のどれか 1 つに入る。
export type Region = TileRect & { readonly name: string; readonly bgm: string };

// 扉。tile まで歩いて止まった人は、to に立つ。to は向こうの扉の前のマスで、扉ではない。
export type Door = { readonly tile: Tile; readonly to: Spot };

// 建物の区画。建っていれば、四角のマスは扉のほか歩けず、扉から中のマップに入る。建設予定地は中を歩ける。
export type Lot = TileRect & { readonly name: string; readonly built: boolean };

// 広場に建てたもの。画面はこの四角の中に、鐘楼とモニターを描く。
export const STRUCTURE_NAMES = ["tower", "monitor"] as const;
export type StructureName = (typeof STRUCTURE_NAMES)[number];

export type TownMap = {
  readonly id: MapId;
  readonly width: number;
  readonly height: number;
  readonly regions: readonly Region[];
  readonly doors: readonly Door[];
  readonly lots: readonly Lot[];
  // マップの中の、歩けるマスか。マップの外と、歩けないタイル（壁・水・木）のあるマスと、建てたものの下のマスは false。
  readonly walkable: (tile: Tile) => boolean;
};

// 町。屋外の港町と、建物の中のマップ。
export type Town = {
  // 配置の版。上がると、町は保存した位置を捨て、全員が船で着き直す。
  readonly layout: number;
  readonly maps: ReadonlyMap<MapId, TownMap>;
  // 船で着いた人が降りるマス（屋外の港町の船着場）。
  readonly spawn: Spot;
  // 船が泊まる四角と、広場に建てたもの。どれも spawn と同じ屋外のマップの上にある。
  readonly berth: TileRect;
  readonly structures: Readonly<Record<StructureName, TileRect>>;
};

export function mapOf(town: Town, id: MapId): TownMap {
  const map = town.maps.get(id);
  if (map === undefined) throw new Error(`町の地図: マップ ${id} がない`);
  return map;
}

// 外から来たマップの ID（町の SQLite に書いた位置など）を、町にあるものだけ通す。
export function mapIdIn(town: Town, raw: unknown): MapId | null {
  return typeof raw === "string" && town.maps.has(raw as MapId) ? (raw as MapId) : null;
}

export function holds(rect: TileRect, tile: Tile): boolean {
  return tile.x >= rect.x && tile.y >= rect.y && tile.x < rect.x + rect.width && tile.y < rect.y + rect.height;
}

export function tilesIn({ x, y, width, height }: TileRect): Tile[] {
  return Array.from({ length: width * height }, (_, i) => ({ x: x + (i % width), y: y + Math.floor(i / width) }));
}

// 歩けるマスの区画。地図を読むときに、歩けるマスはどれも 1 つの区画に入ることを確かめてある。
export function regionAt(map: TownMap, tile: Tile): Region {
  const region = map.regions.find((r) => holds(r, tile));
  if (region === undefined) throw new Error(`町の地図: ${map.id} の ${tile.x},${tile.y} はどの区画にも入らない`);
  return region;
}

type Json = Record<string, unknown>;

// Tiled の gid の上の 4 bit は、タイルの裏返し・回転の印。
const GID_MASK = 0x0fffffff;

function fail(message: string): never {
  throw new Error(`町の地図: ${message}`);
}

function object(value: unknown, what: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(`${what} がオブジェクトでない`);
  return value as Json;
}

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) fail(`${what} が配列でない`);
  return value;
}

function count(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) fail(`${what} が 0 以上の整数でない`);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") fail(`${what} が空でない文字でない`);
  return value;
}

// Tiled のカスタムプロパティ（[{ name, type, value }]）から、name の値を読む。
function property(owner: Json, name: string): unknown {
  const properties = owner.properties === undefined ? [] : list(owner.properties, "properties");
  return properties.map((p) => object(p, "property")).find((p) => p.name === name)?.value;
}

// 歩けないタイルの gid。タイルセットは地図に埋め込んだものだけを読む。
function blockedGids(tilesets: unknown[]): Set<number> {
  const blocked = new Set<number>();
  for (const raw of tilesets) {
    const tileset = object(raw, "tileset");
    if (tileset.source !== undefined) fail("タイルセットを地図に埋め込んでいない（Tiled で「Embed Tileset」にする）");
    const firstgid = count(tileset.firstgid, "tileset の firstgid");
    const tiles = tileset.tiles === undefined ? [] : list(tileset.tiles, "tileset の tiles");
    for (const tile of tiles.map((t) => object(t, "tileset の tile"))) {
      if (property(tile, "walkable") === false) blocked.add(firstgid + count(tile.id, "tile の id"));
    }
  }
  return blocked;
}

// 1 枚のマップを読んだもの。町に 1 つずつのもの（出発点・船・建てたもの・配置の版）は、どのマップにあったかを町を読むときに確かめる。
type ParsedMap = {
  readonly map: TownMap;
  readonly spawn: Tile | null;
  readonly berth: TileRect | null;
  readonly structures: ReadonlyMap<StructureName, TileRect>;
  readonly layout: number | null;
  // 扉の行き先。マップの ID は、町を読むときに確かめる。
  readonly exits: readonly { readonly tile: Tile; readonly map: string; readonly to: Tile }[];
};

// Tiled の JSON の地図（assets/maps/<ID>.json）を 1 枚読む。地図は Tiled で直すので、形が合わなければ投げる。
function parseMap(id: MapId, raw: unknown): ParsedMap {
  const where = (message: string) => `${id}: ${message}`;
  const map = object(raw, where("地図"));
  if (map.orientation !== "orthogonal") fail(where("orthogonal の地図でない"));
  if (map.infinite !== false) fail(where("大きさの決まった地図でない（Tiled で Infinite を外す）"));
  const width = count(map.width, where("width"));
  const height = count(map.height, where("height"));
  const tileSize = count(map.tilewidth, where("tilewidth"));
  if (tileSize === 0 || map.tileheight !== tileSize) fail(where("マスが正方形でない"));
  const layers = list(map.layers, where("layers")).map((layer) => object(layer, where("layer")));
  const blocked = blockedGids(list(map.tilesets, where("tilesets")));

  // 歩けるマスは、どれかのタイルのレイヤーにタイルがあり、どのレイヤーのタイルも歩けないものでないマス。
  const tileLayers = layers.filter((layer) => layer.type === "tilelayer");
  if (tileLayers.length === 0) fail(where("タイルのレイヤーがない"));
  const grid = new Uint8Array(width * height);
  const cells = tileLayers.map((layer) => {
    if (layer.encoding !== undefined && layer.encoding !== "csv") fail(where(`レイヤー ${String(layer.name)} が CSV でない`));
    const data = list(layer.data, where(`レイヤー ${String(layer.name)} の data`));
    if (data.length !== grid.length) fail(where(`レイヤー ${String(layer.name)} のマスの数が地図と合わない`));
    return data.map((gid) => count(gid, where("gid")) & GID_MASK);
  });
  for (let i = 0; i < grid.length; i++) {
    const gids = cells.map((data) => data[i] ?? 0).filter((gid) => gid !== 0);
    grid[i] = gids.length > 0 && !gids.some((gid) => blocked.has(gid)) ? 1 : 0;
  }
  const inside = (tile: Tile) => tile.x >= 0 && tile.y >= 0 && tile.x < width && tile.y < height;
  const walkable = (tile: Tile) => inside(tile) && grid[tile.y * width + tile.x] === 1;

  const objects = (layer: Json) =>
    list(layer.objects, where(`レイヤー ${String(layer.name)} の objects`)).map((o) => object(o, where("object")));
  const toTiles = (px: unknown, what: string) => {
    const value = count(px, where(what));
    if (value % tileSize !== 0) fail(where(`${what} がマスの境目にない`));
    return value / tileSize;
  };
  // マスの境目に合わせて置いた四角のオブジェクトを、マスの四角にする。
  const tileRect = (o: Json, what: string): TileRect => {
    if (o.ellipse || o.point || o.polygon || o.polyline || o.gid !== undefined) fail(where(`${what} が四角でない`));
    const rect = {
      x: toTiles(o.x, `${what} の x`),
      y: toTiles(o.y, `${what} の y`),
      width: toTiles(o.width, `${what} の width`),
      height: toTiles(o.height, `${what} の height`),
    };
    if (rect.width === 0 || rect.height === 0 || rect.x + rect.width > width || rect.y + rect.height > height) {
      fail(where(`${what} がマップからはみ出す`));
    }
    return rect;
  };
  const objectLayer = (name: string) => layers.find((layer) => layer.type === "objectgroup" && layer.name === name);
  const objectsIn = (name: string) => {
    const layer = objectLayer(name);
    return layer === undefined ? [] : objects(layer);
  };

  const regionLayer = objectLayer("regions") ?? fail(where("区画のレイヤー regions がない"));
  const regions = objects(regionLayer).map((o): Region => {
    const name = text(o.name, where("区画の名前"));
    return { name, bgm: text(property(o, "bgm"), where(`区画 ${name} の bgm`)), ...tileRect(o, `区画 ${name}`) };
  });

  // 建てたものは、名前（tower・monitor）ごとに 1 つずつ置く。その下のマスは歩けなくする。
  const structures = new Map<StructureName, TileRect>();
  for (const o of objectsIn("structures")) {
    const name =
      STRUCTURE_NAMES.find((n) => n === o.name) ?? fail(where(`建てたもの ${String(o.name)} は ${STRUCTURE_NAMES.join("・")} のどれでもない`));
    if (structures.has(name)) fail(where(`建てたもの ${name} が 2 つある`));
    structures.set(name, tileRect(o, `建てたもの ${name}`));
  }
  for (const { x, y } of [...structures.values()].flatMap(tilesIn)) grid[y * width + x] = 0;

  const exits = objectsIn("doors").map((o) => {
    const what = `扉 ${String(o.name)}`;
    const rect = tileRect(o, what);
    if (rect.width !== 1 || rect.height !== 1) fail(where(`${what} が 1 マスでない`));
    const tile = { x: rect.x, y: rect.y };
    if (!walkable(tile)) fail(where(`${what} のマス ${tile.x},${tile.y} が歩けない`));
    return {
      tile,
      map: text(property(o, "toMap"), where(`${what} の toMap`)),
      to: { x: count(property(o, "toX"), where(`${what} の toX`)), y: count(property(o, "toY"), where(`${what} の toY`)) },
    };
  });
  const isDoor = (tile: Tile) => exits.some((exit) => exit.tile.x === tile.x && exit.tile.y === tile.y);

  const lots = objectsIn("lots").map((o): Lot => {
    const name = text(o.name, where("建物の区画の名前"));
    const built = property(o, "built");
    if (typeof built !== "boolean") fail(where(`建物の区画 ${name} の built が true・false でない`));
    return { name, built, ...tileRect(o, `建物の区画 ${name}`) };
  });
  // 扉があるのは、建っている建物だけ。建っている建物には、扉が 1 つ以上ある。
  for (const lot of lots) {
    const doors = exits.filter((exit) => holds(lot, exit.tile)).length;
    if (lot.built && doors === 0) fail(where(`建っている ${lot.name} に扉がない`));
    if (!lot.built && doors > 0) fail(where(`まだ建っていない ${lot.name} に扉がある`));
  }

  // 歩けるマスは、どれも区画のどれか 1 つに入る。区画の四角は重ならない。
  const owner = new Int32Array(width * height).fill(-1);
  regions.forEach((region, i) => {
    for (const { x, y } of tilesIn(region)) {
      if (owner[y * width + x] !== -1) fail(where(`区画 ${region.name} が、ほかの区画と ${x},${y} で重なる`));
      owner[y * width + x] = i;
    }
  });
  for (const tile of tilesIn({ x: 0, y: 0, width, height })) {
    if (walkable(tile) && owner[tile.y * width + tile.x] === -1) fail(where(`歩けるマス ${tile.x},${tile.y} がどの区画にも入らない`));
  }

  const points = objectsIn("points");
  const spawnObject = points.find((o) => o.name === "spawn");
  let spawn: Tile | null = null;
  if (spawnObject !== undefined) {
    if (spawnObject.point !== true) fail(where("出発点 spawn が point でない"));
    spawn = { x: Math.floor(count(spawnObject.x, where("spawn の x")) / tileSize), y: Math.floor(count(spawnObject.y, where("spawn の y")) / tileSize) };
    if (!walkable(spawn) || isDoor(spawn)) fail(where(`出発点 ${spawn.x},${spawn.y} が、扉でない歩けるマスでない`));
  }
  const berthObject = points.find((o) => o.name === "berth");
  const berth = berthObject === undefined ? null : tileRect(berthObject, "船の泊まるところ berth");
  if (berth !== null && tilesIn(berth).some(walkable)) fail(where("船の泊まるところが、歩けるマスにかかる"));
  const layoutValue = property(map, "layout");
  const layout = layoutValue === undefined ? null : count(layoutValue, where("配置の版 layout"));

  return { map: { id, width, height, regions, doors: [], lots, walkable }, spawn, berth, structures, layout, exits };
}

// 町の地図を全部読む。raws は、マップの ID ごとの Tiled の JSON。扉の行き先と、町に 1 つずつのものを確かめる。
export function parseTown(raws: Readonly<Record<string, unknown>>): Town {
  const parsed = Object.entries(raws).map(([id, raw]) => parseMap(id as MapId, raw));
  const byId = new Map(parsed.map((p) => [p.map.id, p]));
  const one = <T>(what: string, pick: (p: ParsedMap) => T | null): { readonly id: MapId; readonly value: T } => {
    const found = parsed.flatMap((p) => {
      const value = pick(p);
      return value === null ? [] : [{ id: p.map.id, value }];
    });
    const [first, ...rest] = found;
    if (first === undefined) fail(`${what} がどのマップにもない`);
    if (rest.length > 0) fail(`${what} が ${found.map((f) => f.id).join("・")} の 2 つ以上のマップにある`);
    return first;
  };
  const spawn = one("出発点 spawn", (p) => p.spawn);
  const onSpawnMap = <T>(what: string, pick: (p: ParsedMap) => T | null): T => {
    const found = one(what, pick);
    if (found.id !== spawn.id) fail(`${what} が、出発点のあるマップ ${spawn.id} にない`);
    return found.value;
  };
  const berth = onSpawnMap("船の泊まるところ berth", (p) => p.berth);
  const layout = onSpawnMap("配置の版 layout", (p) => p.layout);
  const structures = {
    tower: onSpawnMap("建てたもの tower", (p) => p.structures.get("tower") ?? null),
    monitor: onSpawnMap("建てたもの monitor", (p) => p.structures.get("monitor") ?? null),
  };

  const maps = new Map<MapId, TownMap>();
  for (const { map, exits } of parsed) {
    const doors = exits.map(({ tile, map: toMap, to }): Door => {
      const target = byId.get(toMap as MapId) ?? fail(`${map.id}: 扉 ${tile.x},${tile.y} の行き先のマップ ${toMap} がない`);
      const inTarget = (t: Tile) => target.exits.some((exit) => exit.tile.x === t.x && exit.tile.y === t.y);
      if (!target.map.walkable(to) || inTarget(to)) fail(`${map.id}: 扉 ${tile.x},${tile.y} の行き先 ${toMap} の ${to.x},${to.y} が、扉でない歩けるマスでない`);
      return { tile, to: { map: target.map.id, tile: to } };
    });
    maps.set(map.id, { ...map, doors });
  }
  return { layout, maps, spawn: { map: spawn.id, tile: spawn.value }, berth, structures };
}

export function workshopId(plot: number): MapId {
  return `workshop-${plot}` as MapId;
}

export function deskCount(members: number): number {
  if (!Number.isSafeInteger(members) || members < 0) throw new RangeError("人数は 0 以上の整数にしてください");
  return (Math.floor(members / 4) + 1) * 4;
}

export function workshopLayout(shop: Workshop) {
  const seats = deskCount(shop.members);
  const vertical = seats <= 12;
  const bench = vertical ? 6 : seats / 4 + 2;
  const height = Math.max(5, vertical ? seats / 2 + 3 : 12);
  const store = bench + 1;
  const gallery = shop.kind === "PJ" && shop.stage >= 2;
  return { vertical, bench, store, gallery, width: store + (gallery ? 11 : 5), height };
}

export function workshopFloor({ vertical, bench, store, width, height }: ReturnType<typeof workshopLayout>, { x, y }: Tile): boolean {
  if (x < 0 || x >= width || y < 1 || y >= height) return false;
  // 作業場は机のマスだけを塞ぐ。椅子に座れるよう、椅子と通路は歩ける。
  if (x < bench) return vertical
    ? !((x === 2 || x === 3) && y >= 2 && y <= height - 2)
    : !(x >= 1 && x <= bench - 2 && [3, 4, 8, 9].includes(y));
  const row = y - (height - 4);
  if (row < 0) return false;
  if (x === bench || x === store + 5) return row === 3;
  if (x < store + 5) return row !== 0 || x >= store + 2;
  return row % 2 === 1 || x >= store + 8;
}

export function isWestWorkshop(lot: Lot): boolean {
  return lot.x < 43;
}

export function withBuildings(base: Town, stage: number, shops: readonly Workshop[]): Town {
  const outside = mapOf(base, base.spawn.map);
  const maps = new Map(base.maps);
  const doors = [...outside.doors];
  const lots = outside.lots.map(lot => {
    const shop = shops.find(s => lot.name === `工房 ${s.plot}`);
    if (!shop) return lot;
    const id = workshopId(shop.plot);
    const tile = { x: lot.x + (isWestWorkshop(lot) ? 2 : 1), y: lot.y + lot.height - 1 };
    const layout = workshopLayout(shop);
    const { width, height, store } = layout;
    doors.push({ tile, to: { map: id, tile: { x: store + 2, y: height - 2 } } });
    maps.set(id, {
      id, width, height, lots: [],
      regions: [{ x: 0, y: 0, width, height, name: shop.name + "の工房", bgm: "workshop" }],
      doors: [{ tile: { x: store + 2, y: height - 1 }, to: { map: outside.id, tile: { x: tile.x, y: tile.y + 1 } } }],
      walkable: p => workshopFloor(layout, p),
    });
    return { ...lot, built: true };
  });
  if (stage >= 4) {
    const tower = base.structures.tower;
    lots.push({ ...tower, name: "鐘楼", built: true });
    doors.push({
      tile: { x: tower.x + Math.floor(tower.width / 2), y: tower.y + tower.height - 1 },
      to: { map: "belfry" as MapId, tile: { x: 4, y: 8 } },
    });
  } else {
    // 入れない間は、中の地図もない。段が戻っても、中に人を残さない。
    for (const id of ["belfry", "belfry-top"]) maps.delete(id as MapId);
  }
  const buildings = lots.filter(l => l.built && l.name.startsWith("工房 "));
  maps.set(outside.id, { ...outside, lots, doors,
    walkable: p => (outside.walkable(p) && !buildings.some(l => holds(l, p))) || doors.some(d => d.tile.x === p.x && d.tile.y === p.y),
  });
  return { ...base, maps };
}
