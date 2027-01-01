import { buildingTarget } from "./maps";
import { OUTDOOR, TOWN, TOWN_JSON, type Tile, type Presence, type TownMap, mapOf, positionAt, tileOf, holds, settle, tilesIn } from "@nutmeg/shared";

const colors: Record<string, string> = {
  sea: "#468ccb", sand: "#decc96", pier: "#684226", plaza: "#cdbfa4", road: "#b2a286",
  grass: "#5d8f4e", hill: "#7ea45c", workshop: "#b59a76", lot: "#b59a76", roof: "#aa4e3a", facade: "#684226",
  door: "#51301d", tree: "#386c3a", rock: "#807e7a", cliff: "#8c8168", stairs: "#e0d6bd",
  // 建物の中（3D の町の地面が使う）。
  floor: "#8a5c38", wall: "#4a3326", counter: "#6a4426",
};

// タイルの種類の色。知らない種類は灰色。
export function tileColor(kind: string): string {
  return colors[kind] ?? "#808080";
}

// TownMap は歩けるかだけを持つので、色は読み込み元のタイルの種類から引く。建物の中のマップには structures がない。
export function mapColors(
  map: TownMap,
  json: (typeof TOWN_JSON)[keyof typeof TOWN_JSON],
  structures: Partial<typeof TOWN.structures> = {},
): string[] {
  const ground = json.layers.find(layer => layer.name === "ground");
  const set = json.tilesets[0];
  if (!ground || !("data" in ground) || !set) throw new Error("町の地面がない");
  const kinds = new Map(set.tiles.map(tile => [tile.id + set.firstgid, tile.type]));
  const pixels = ground.data.map(gid => tileColor(kinds.get(gid & 0x0fffffff) ?? ""));
  for (const [name, rect] of Object.entries(structures)) {
    if (rect === undefined) continue;
    for (const { x, y } of tilesIn(rect)) pixels[y * map.width + x] = name === "tower" ? "#796956" : "#394053";
  }
  return pixels;
}

// 場所が分からない人（建物がなくなった直後で、まだ外に出た知らせが届いていない人など）は undefined。
export function mapPoint(person: Presence, now: number, town = TOWN) {
  const { map, motion } = settle(town, person, now);
  const point = tileOf(positionAt(motion, now));
  const area = town.maps.get(map)?.regions.find(r => holds(r, point))?.name;
  if (area === undefined) return;
  if (map === OUTDOOR.id) return { map, ...point, area, inside: false };
  const door = mapOf(town, OUTDOOR.id).doors.find(d => d.to.map === (map === "belfry-top" ? "belfry" : map));
  if (!door) return;
  return { map, ...door.tile, area: map === "belfry" || map === "belfry-top" ? area : area + "の中", inside: true };
}

const tiles = tilesIn({ x: 0, y: 0, width: OUTDOOR.width, height: OUTDOOR.height });

export function mapTarget(tap: Tile, town = TOWN, from = tap): Tile {
  const map = mapOf(town, OUTDOOR.id);
  const front = buildingTarget(map, tap, town, from);
  if (front) return front;

  // 上下左右のマス数で比べる。建物や海の上でも、押した場所に近い側に着く。
  const distance = (p: Tile) => Math.abs(p.x - tap.x) + Math.abs(p.y - tap.y);
  const destinations = tiles.filter(p => map.walkable(p) && !map.doors.some(d => d.tile.x === p.x && d.tile.y === p.y));
  return destinations.reduce((best, p) => distance(p) < distance(best) ? p : best);
}
