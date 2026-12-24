import { OUTDOOR, TOWN, TOWN_JSON, type TownMap } from "@nutmeg/shared";
import { mapColors } from "./minimap";

// 工房の中のように、地図のファイルがないマップの床と壁の色。
const FLOOR = "#8a5c38";
const WALL = "#4a3326";

// マップの地面の、マスごとの色（#rrggbb）。並びは左上から右へ、行ごとに下へ。
// 地図のファイル（TOWN_JSON）があるマップはタイルの種類から色を引き、屋外は鐘楼とモニターの四角も塗る（右下の地図と同じ色）。
// 工房の中は地図のファイルがないので、歩けるマスを床、歩けないマスを壁の色にする。
export function groundColors(map: TownMap): string[] {
  if (map.id === OUTDOOR.id) return mapColors(map, TOWN_JSON.town, TOWN.structures);
  const json = map.id in TOWN_JSON ? TOWN_JSON[map.id as keyof typeof TOWN_JSON] : undefined;
  if (json !== undefined) return mapColors(map, json);
  const colors: string[] = [];
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) colors.push(map.walkable({ x, y }) ? FLOOR : WALL);
  return colors;
}

// 地面に貼る絵の画素（RGBA）。1 画素が 1 マス。
// 絵の 1 行目は面の下の端（3D では地図の南の端）に貼られるので、地図の下の行から並べる。
export function groundPixels(colors: readonly string[], width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const hex = colors[y * width + x] ?? "#808080";
      const at = ((height - 1 - y) * width + x) * 4;
      pixels[at] = parseInt(hex.slice(1, 3), 16);
      pixels[at + 1] = parseInt(hex.slice(3, 5), 16);
      pixels[at + 2] = parseInt(hex.slice(5, 7), 16);
      pixels[at + 3] = 255;
    }
  }
  return pixels;
}
