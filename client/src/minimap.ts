import { OUTDOOR, TOWN, TOWN_JSON, type Presence, type TownMap, mapOf, positionAt, regionAt, settle, tilesIn } from "@nutmeg/shared";

const colors: Record<string, string> = {
  sea: "#468ccb", sand: "#decc96", pier: "#684226", plaza: "#cdbfa4", road: "#b2a286",
  grass: "#5d8f4e", hill: "#7ea45c", workshop: "#b59a76", lot: "#b59a76", roof: "#aa4e3a", facade: "#684226",
  door: "#51301d", tree: "#386c3a", rock: "#807e7a",
};

// TownMap は歩けるかだけを持つので、色は読み込み元のタイルの種類から引く。
export function mapColors(map: TownMap, json: typeof TOWN_JSON.town, structures: typeof TOWN.structures): string[] {
  const ground = json.layers.find(layer => layer.name === "ground");
  const set = json.tilesets[0];
  if (!ground || !("data" in ground) || !set) throw new Error("町の地面がない");
  const kinds = new Map(set.tiles.map(tile => [tile.id + set.firstgid, tile.type]));
  const pixels = ground.data.map(gid => colors[kinds.get(gid & 0x0fffffff) ?? ""] ?? "#808080");
  for (const [name, rect] of Object.entries(structures)) {
    for (const { x, y } of tilesIn(rect)) pixels[y * map.width + x] = name === "tower" ? "#796956" : "#394053";
  }
  return pixels;
}

export function mapPoint(person: Presence, now: number) {
  const { map, motion } = settle(TOWN, person, now);
  const point = positionAt(motion, now);
  const area = regionAt(mapOf(TOWN, map), { x: Math.round(point.x), y: Math.round(point.y) }).name;
  if (map === OUTDOOR.id) return { map, ...point, area, inside: false };
  const door = OUTDOOR.doors.find(d => d.to.map === map);
  if (!door) throw new Error("建物の扉がない");
  return { map, ...door.tile, area: area + "の中", inside: true };
}
