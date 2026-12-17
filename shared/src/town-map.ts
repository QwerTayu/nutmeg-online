import type { Tile } from "./motion";

// このファイルは値を import しない。確かめるスクリプト（scripts/）が、node でそのまま読むため。

export const REGION_KINDS = ["plaza", "room", "street"] as const;
export type RegionKind = (typeof REGION_KINDS)[number];

// マスで持つ四角。x, y が左上のマスで、width, height がマスの数。
export type TileRect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

// 区画。
export type Region = TileRect & { readonly name: string; readonly kind: RegionKind };

// 広場に建てたもの。画面はこの四角の中に、時計塔とモニターを描く。
export const STRUCTURE_NAMES = ["tower", "monitor"] as const;
export type StructureName = (typeof STRUCTURE_NAMES)[number];

export type TownMap = {
  readonly width: number;
  readonly height: number;
  readonly regions: readonly Region[];
  // 建てたものの置き場所。この四角のマスは歩けない。
  readonly structures: Readonly<Record<StructureName, TileRect>>;
  // つないだ人を立たせるところ。歩けるマス。
  readonly spawn: Tile;
  // 町の中の、歩けるマスか。町の外と、歩けないタイル（壁・木）のあるマスと、建てたものの下のマスは false。
  readonly walkable: (tile: Tile) => boolean;
};

export function regionAt(map: TownMap, tile: Tile): Region | null {
  const holds = (r: Region) => tile.x >= r.x && tile.y >= r.y && tile.x < r.x + r.width && tile.y < r.y + r.height;
  return map.regions.find(holds) ?? null;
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

// Tiled の JSON の地図（assets/maps/town.json）を読む。地図は Tiled で直すので、形が合わなければ投げる。
export function parseTownMap(raw: unknown): TownMap {
  const map = object(raw, "地図");
  if (map.orientation !== "orthogonal") fail("orthogonal の地図でない");
  if (map.infinite !== false) fail("大きさの決まった地図でない（Tiled で Infinite を外す）");
  const width = count(map.width, "width");
  const height = count(map.height, "height");
  const tileSize = count(map.tilewidth, "tilewidth");
  if (tileSize === 0 || map.tileheight !== tileSize) fail("マスが正方形でない");
  const layers = list(map.layers, "layers").map((layer) => object(layer, "layer"));
  const blocked = blockedGids(list(map.tilesets, "tilesets"));

  // 歩けるマスは、どれかのタイルのレイヤーにタイルがあり、どのレイヤーのタイルも歩けないものでないマス。
  const tileLayers = layers.filter((layer) => layer.type === "tilelayer");
  if (tileLayers.length === 0) fail("タイルのレイヤーがない");
  const grid = new Uint8Array(width * height);
  const cells = tileLayers.map((layer) => {
    if (layer.encoding !== undefined && layer.encoding !== "csv") fail(`レイヤー ${String(layer.name)} が CSV でない`);
    const data = list(layer.data, `レイヤー ${String(layer.name)} の data`);
    if (data.length !== grid.length) fail(`レイヤー ${String(layer.name)} のマスの数が地図と合わない`);
    return data.map((gid) => count(gid, "gid") & GID_MASK);
  });
  for (let i = 0; i < grid.length; i++) {
    const gids = cells.map((data) => data[i] ?? 0).filter((gid) => gid !== 0);
    grid[i] = gids.length > 0 && !gids.some((gid) => blocked.has(gid)) ? 1 : 0;
  }
  const walkable = (tile: Tile) =>
    tile.x >= 0 && tile.y >= 0 && tile.x < width && tile.y < height && grid[tile.y * width + tile.x] === 1;

  const objects = (layer: Json) => list(layer.objects, `レイヤー ${String(layer.name)} の objects`).map((o) => object(o, "object"));
  const toTiles = (px: unknown, what: string) => {
    const value = count(px, what);
    if (value % tileSize !== 0) fail(`${what} がマスの境目にない`);
    return value / tileSize;
  };
  // マスの境目に合わせて置いた四角のオブジェクトを、マスの四角にする。
  const tileRect = (o: Json, what: string): TileRect => {
    if (o.ellipse || o.point || o.polygon || o.polyline || o.gid !== undefined) fail(`${what} が四角でない`);
    return {
      x: toTiles(o.x, `${what} の x`),
      y: toTiles(o.y, `${what} の y`),
      width: toTiles(o.width, `${what} の width`),
      height: toTiles(o.height, `${what} の height`),
    };
  };
  const objectLayer = (name: string, what: string) =>
    layers.find((layer) => layer.type === "objectgroup" && layer.name === name) ?? fail(`${what}のレイヤー ${name} がない`);

  const regions = objects(objectLayer("regions", "区画")).map((region): Region => {
    const name = region.name;
    if (typeof name !== "string" || name === "") fail("名前のない区画がある");
    const rect = tileRect(region, `区画 ${name}`);
    const kind = property(region, "kind");
    const known = REGION_KINDS.find((k) => k === kind);
    if (known === undefined) fail(`区画 ${name} の kind が ${REGION_KINDS.join("・")} のどれでもない`);
    return { name, kind: known, ...rect };
  });

  // 建てたものは、名前（tower・monitor）ごとに 1 つずつ置く。その下のマスは歩けなくする。
  const placed = new Map<StructureName, TileRect>();
  for (const o of objects(objectLayer("structures", "建てたもの"))) {
    const name = STRUCTURE_NAMES.find((n) => n === o.name) ?? fail(`建てたもの ${String(o.name)} は ${STRUCTURE_NAMES.join("・")} のどれでもない`);
    if (placed.has(name)) fail(`建てたもの ${name} が 2 つある`);
    placed.set(name, tileRect(o, `建てたもの ${name}`));
  }
  const structure = (name: StructureName) => placed.get(name) ?? fail(`建てたもの ${name} がない`);
  const structures = { tower: structure("tower"), monitor: structure("monitor") };
  for (const rect of placed.values()) {
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) if (walkable({ x, y })) grid[y * width + x] = 0;
    }
  }

  const spawnObject = layers
    .filter((layer) => layer.type === "objectgroup")
    .flatMap(objects)
    .find((o) => o.name === "spawn" && o.point === true);
  if (spawnObject === undefined) fail("出発点（point の spawn）がない");
  const spawn = {
    x: Math.floor(count(spawnObject.x, "spawn の x") / tileSize),
    y: Math.floor(count(spawnObject.y, "spawn の y") / tileSize),
  };
  if (!walkable(spawn)) fail(`出発点 ${spawn.x},${spawn.y} が歩けるマスでない`);

  return { width, height, regions, structures, spawn, walkable };
}
