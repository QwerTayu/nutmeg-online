import type { Path, Tile } from "@nutmeg/shared";

export function lPath(from: Tile, to: Tile): Path {
  const tiles: Tile[] = [];
  const dx = Math.sign(to.x - from.x);
  const dy = Math.sign(to.y - from.y);
  for (let x = from.x + dx; x !== to.x + dx; x += dx) tiles.push({ x, y: from.y });
  for (let y = from.y + dy; y !== to.y + dy; y += dy) tiles.push({ x: to.x, y });
  return [from, ...tiles];
}
