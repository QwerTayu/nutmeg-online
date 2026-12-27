import type { Tile } from "@nutmeg/shared";

// 歩く向き。x と y は整数で、その向きに 1 歩で進む 1/16 マスの数（shared/src/motion.ts の GRID）。矢印キーの 8 方向は、どれも -1・0・1。
// 道の点は 1/16 マスの格子に乗るので、向きを細かくするほど 1 歩が長くなる。1 歩の縦と横は、長い方でも FINE（半マス）まで。
const FINE = 8;
// これより近い向きが短い 1 歩で見つかれば、それにする（ラジアン。2 度）。
const CLOSE = Math.PI / 90;

export const angleOf = ({ x, y }: Tile): number => Math.atan2(y, x);
// 2 つの角の差（0〜π）。
export const apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// angle（ラジアン）にいちばん近い向き。どの角からも 4 度は離れない。
export function headingToward(angle: number): Tile {
  const cos = Math.cos(angle), sin = Math.sin(angle), long = Math.max(Math.abs(cos), Math.abs(sin));
  let best: Tile = { x: 0, y: 0 }, off = Infinity;
  for (let n = 1; n <= FINE && off > CLOSE; n++) {
    const step = { x: Math.round((cos / long) * n) || 0, y: Math.round((sin / long) * n) || 0 }, miss = apart(angleOf(step), angle);
    if (miss < off - 1e-9) [best, off] = [step, miss];
  }
  return best;
}
