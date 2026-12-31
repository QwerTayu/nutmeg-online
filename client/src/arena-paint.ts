import type { PaletteName } from "@nutmeg/shared";

export type Rect = (x: number, y: number, w: number, h: number, c: PaletteName, alpha?: number) => void;

// 板の色や小物の位置は、描き直しても変わらないようにする。
export const hash = (a: number, b = 0, c = 0) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
