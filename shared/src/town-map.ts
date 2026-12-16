import type { Tile } from "./motion";

// このファイルは値を import しない。確かめるスクリプト（scripts/）が、node でそのまま読むため。

export const REGION_KINDS = ["plaza", "room", "street"] as const;
export type RegionKind = (typeof REGION_KINDS)[number];

// 区画。範囲はマスで持つ。x, y が左上のマスで、width, height がマスの数。
export type Region = {
  readonly name: string;
  readonly kind: RegionKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type TownMap = {
  readonly width: number;
  readonly height: number;
  readonly regions: readonly Region[];
  // つないだ人を立たせるところ。歩けるマス。
  readonly spawn: Tile;
  // 町の中の、歩けるマスか。町の外と、歩けないタイル（壁・木）のあるマスは false。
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
  const regionLayer = layers.find((layer) => layer.type === "objectgroup" && layer.name === "regions");
  if (regionLayer === undefined) fail("区画のレイヤー regions がない");
  const regions = objects(regionLayer).map((region): Region => {
    const name = region.name;
    if (typeof name !== "string" || name === "") fail("名前のない区画がある");
    if (region.ellipse || region.point || region.polygon || region.polyline || region.gid !== undefined) {
      fail(`区画 ${name} が四角でない`);
    }
    const kind = property(region, "kind");
    const known = REGION_KINDS.find((k) => k === kind);
    if (known === undefined) fail(`区画 ${name} の kind が ${REGION_KINDS.join("・")} のどれでもない`);
    const rect = {
      x: toTiles(region.x, `区画 ${name} の x`),
      y: toTiles(region.y, `区画 ${name} の y`),
      width: toTiles(region.width, `区画 ${name} の width`),
      height: toTiles(region.height, `区画 ${name} の height`),
    };
    return { name, kind: known, ...rect };
  });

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

  return { width, height, regions, spawn, walkable };
}
