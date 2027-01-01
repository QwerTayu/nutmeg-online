import { roomLevels, TOWN, type MapId, OUTDOOR, type Point, TOWN_JSON, WORLD_SCALE } from "@nutmeg/shared";
import type { Vector3 } from "three";
import { type Relief, worldOf } from "../view3d";

// 屋外の町の、マスごとの地面の種類と、高さ。
// 高いのは見た目だけで、歩けるマスと道の探し方は、平らな地図のまま使う（ADR.md の 2026-12-24 の行）。
// 丘の縁のマス（cliff）は歩けないので、丘と下の道の間は、石段（stairs）だけで行き来する。

const TILE = WORLD_SCALE.voxelsPerTile;
// 町は縦も横も TILES マス。
export const TILES = OUTDOOR.width;
export const SIZE = TILES * TILE;

// マスの地面の種類（assets/maps/town.json のタイルの type）。町の外は null。
const kinds: readonly string[] = (() => {
  const { layers, tilesets } = TOWN_JSON.town, ground = layers.find(layer => layer.name === "ground"), set = tilesets[0];
  if (!ground || !("data" in ground) || !set) throw new Error("町の地面がない");
  const types = new Map(set.tiles.map(tile => [tile.id + set.firstgid, tile.type]));
  return ground.data.map(gid => types.get(gid & 0x0fffffff) ?? "");
})();
export const kindAt = (x: number, y: number): string | null => (x < 0 || y < 0 || x >= TILES || y >= TILES ? null : kinds[y * TILES + x]!);

// 丘の高さ（ボクセル）。2 マス分。
export const HILL = TILE * 2;
// 地図の上から HILL_ROWS 行が丘。町の外でも、同じ線から北を高くする。
export const HILL_ROWS = 12;
// 石段の四角（マス）。丘の縁の線まで下りる。
export const STAIRS = (() => {
  const steps = kinds.flatMap((kind, i) => (kind === "stairs" ? [{ x: i % TILES, y: Math.floor(i / TILES) }] : []));
  const xs = steps.map(({ x }) => x), ys = steps.map(({ y }) => y), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 };
})();

// マスの高さ。石段のマスは、上の端の高さ。
export const levelAt = (y: number): number => (y < HILL_ROWS ? HILL : 0);
// 地面の上の点（ボクセル）の高さ。石段は、段の角をならした坂とみなす（歩く人が、段ごとに跳ねないように）。
export function floorAt(x: number, z: number): number {
  const down = z - STAIRS.y * TILE;
  if (kindAt(Math.floor(x / TILE), Math.floor(z / TILE)) !== "stairs") return levelAt(Math.floor(z / TILE));
  return Math.max(0, HILL * (1 - down / (STAIRS.height * TILE)));
}
// 地面の上の点の傾き（ラジアン）。石段は南へ下る。
export const slopeAt = (x: number, z: number): number =>
  kindAt(Math.floor(x / TILE), Math.floor(z / TILE)) === "stairs" ? Math.atan2(HILL, STAIRS.height * TILE) : 0;
export const RELIEF: Relief = { top: HILL, at: floorAt };

// 押した位置は段の前面でも光線を止めるので、段の角をならさない。
const reliefs = new Map<MapId, Relief>();
for (const { id, width, height } of TOWN.maps.values()) {
  const level = roomLevels[id];
  if (level) reliefs.set(id, {
    top: Math.max(...Array.from({ length: width * height }, (_, i) => level(i % width, Math.floor(i / width)))),
    at: (x, z) => level(Math.floor(x / TILE), Math.floor(z / TILE)),
  });
}
export const roomRelief = (id: MapId) => reliefs.get(id);

// 足元だけ、境の前後 6 ボクセルでとなりの高さにつなぐ。角では縦横の両方をならす。
function roomFloor(level: (x: number, y: number) => number, x: number, z: number): number {
  const i = Math.round(x / TILE), j = Math.round(z / TILE);
  const blend = (distance: number) => Math.max(0, Math.min(1, (distance + 6) / 12));
  const u = blend(x - i * TILE), v = blend(z - j * TILE);
  const row = (y: number) => level(i - 1, y) * (1 - u) + level(i, y) * u;
  return row(j - 1) * (1 - v) + row(j) * v;
}

// マップ map の点に立つ人の足元。
export function feetAt(map: MapId, point: Point): Vector3 {
  const feet = worldOf(point);
  const level = roomLevels[map];
  if (level) return feet.setY(roomFloor(level, feet.x, feet.z));
  return map === OUTDOOR.id ? feet.setY(floorAt(feet.x, feet.z)) : feet;
}
