// 空白は外壁の外。門の通路から高い段へ飛び乗れないよう、通路の両わきも壁にする。
export const ARENA = [
  "         WWW         ",
  "      WWWWWWWWW      ",
  "    WWWWWWWWWWWWW    ",
  "   WWWWSSSSSSSWWWW   ",
  "  WWWWWSSSSSSSWWWWW  ",
  "  WWWWWSSSSSSSWWWWW  ",
  " WW43221.....12234WW ",
  " WW4321.......1234WW ",
  " W4321.........1234W ",
  "WW4321.........1234WW",
  "WW4321.........1234WW",
  "WW4321.........1234WW",
  " W4321.........1234W ",
  " WW4321.......1234WW ",
  " WW43221.....12234WW ",
  "  WW43221...12234WW  ",
  "  WWW433W...W334WWW  ",
  "   WWW44W...W44WWW   ",
  "    WWWWW...WWWWW    ",
  "      WWW...WWW      ",
  "         WDW         ",
] as const;

// 客席と舞台の高さ（ボクセル）。
export function arenaLevel(x: number, y: number): number {
  const cell = ARENA[y]?.[x];
  return cell === "S" ? 10 : cell && "1234".includes(cell) ? Number(cell) * 8 : 0;
}
