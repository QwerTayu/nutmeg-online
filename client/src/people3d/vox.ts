import type { HAIR_RAMPS, MATERIAL_RAMPS, SKIN_RAMPS } from "@nutmeg/shared";

// 住人の部品 1 つ分のボクセル。見本の docs/design/voxel/src/vox.js を TypeScript に写したもの。
// 色は「素材:段」（段 0 = 暗い … 3 = 明るい）。肌・髪・染める布（dye）と顔の色は、人ごとに違う（rig.ts の painter が決める）。

export type MaterialName = keyof typeof MATERIAL_RAMPS;
export type SkinName = keyof typeof SKIN_RAMPS;
export type HairName = keyof typeof HAIR_RAMPS;
type FaceColor = "white" | "iris" | "blush" | "mouth" | "lash" | "inner";
export type Surface = MaterialName | "skin" | "hair" | "dye" | FaceColor;
export type Paint = `${Surface}:${number}`;
type Painter = (x: number, y: number, z: number) => Paint | null;

// ボクセルの番号。x・y・z（-64〜63）を 7 ビットずつに詰める。番号に STEP を足し引きすると、となりのボクセルの番号になる。
export const STEP = [1 << 14, 1 << 7, 1] as const;
const HALF = 64;
const keyOf = (x: number, y: number, z: number) => (x + HALF) * STEP[0] + (y + HALF) * STEP[1] + (z + HALF);
export const cellOf = (key: number) => [(key >> 14) - HALF, ((key >> 7) & 127) - HALF, (key & 127) - HALF] as const;

export class Vox {
  readonly cells = new Map<number, Paint>();

  set(x: number, y: number, z: number, paint: Paint | null | undefined): this {
    if (paint) this.cells.set(keyOf(x, y, z), paint);
    return this;
  }

  del(x: number, y: number, z: number): this {
    this.cells.delete(keyOf(x, y, z));
    return this;
  }

  // 両端を含む箱。
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint | Painter): this {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++)
      this.set(x, y, z, typeof paint === "function" ? paint(x, y, z) : paint);
    return this;
  }

  // 箱の前後左右の面だけ（上着など、体の外側に着せる殻）。
  shell(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, paint: Paint | Painter): this {
    return this.box(x0, y0, z0, x1, y1, z1, (x, y, z) =>
      x === x0 || x === x1 || z === z0 || z === z1 ? (typeof paint === "function" ? paint(x, y, z) : paint) : null);
  }

  // 正面を向いた面に、絵を貼る。rows は上の行から。key にない文字（"."）のところは、何もしない。
  front(ox: number, oy: number, depth: number, rows: readonly string[], key: Readonly<Record<string, Paint>>): this {
    rows.forEach((row, r) => [...row].forEach((ch, i) => this.set(ox + i, oy - r, depth, key[ch])));
    return this;
  }

  // x を反対にした写し。右腕は、左腕と同じ形を裏返して作る。
  mirrored(): Vox {
    const out = new Vox();
    for (const [key, paint] of this.cells) {
      const [x, y, z] = cellOf(key);
      out.set(-1 - x, y, z, paint);
    }
    return out;
  }
}

const BLOTCH = [0, 1, 1, 0, 0, 2, 1, 0, 1, 0, 0, 1];

// 布の塗り。下へ向かって 1 段ずつ暗くし、境目を塊でずらす。1 ボクセルごとの乱数は使わない。
export function cloth(mat: Surface, y0: number, y1: number, { hi = 3, base = 2, lo = 1, seed = 0 } = {}) {
  const h = y1 - y0 + 1;
  return (x: number, y: number, z: number): Paint => {
    const k = BLOTCH[(((x + 40) >> 1) * 5 + ((z + 40) >> 1) * 3 + seed) % BLOTCH.length];
    const up = y1 - y, down = y - y0;
    if (up === 0 || (k === 2 && up === 1)) return `${mat}:${hi}`;
    if (down < h * 0.22 + (k ? 1 : 0)) return `${mat}:${lo}`;
    return `${mat}:${base}`;
  };
}
