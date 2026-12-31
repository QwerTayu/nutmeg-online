import { iron, mod, planks, q } from "../voxel/kit";
import { Grid, type Paint, type PaintAt, hash } from "../voxel/grid";

// 部屋の家具。どれも足元の真ん中が原点で、正面は手前（+z）。座面は 9、机は 16、カウンターは 21 の高さにそろえる。
// 壁に掛ける物（棚・旗・海図・灯り・扉）は、左の下の角か、下の端の真ん中が原点。
// 見本（docs/design/voxel/src/furniture.js）を写したもの。形を変えるときは、先に見本を直す。
// accent は、差し色の素材の名前（工房ではギルドの色。accent.ts）。

const inDisc = (x: number, z: number, r: number): boolean => Math.hypot(x + 0.5, z + 0.5) < r;
export const disc = (g: Grid, cx: number, cz: number, r: number, y0: number, y1: number, c: string | PaintAt): Grid =>
  g.box(Math.floor(cx - r), y0, Math.floor(cz - r), Math.ceil(cx + r), y1, Math.ceil(cz + r), (x, y, z) =>
    inDisc(x - cx, z - cz, r) ? (typeof c === "function" ? c(x, y, z) : c) : null);
// 横に張った板の色。
export const plank = (x: number, z: number, base = 2, seed = 0): string =>
  `timber:${mod(z, 5) === 0 ? base - 0.75 : q(base + (hash(Math.floor(z / 5), x >> 4, seed) - 0.5) * 0.5)}`;

const mug = (g: Grid, x: number, y: number, z: number): Grid =>
  g.box(x, y, z, x + 2, y + 3, z + 2, (_, b) => (b === y + 3 ? "cream:3" : "hide:1.5")).set(x + 3, y + 1, z + 1, "hide:1").set(x + 3, y + 2, z + 1, "hide:1");
const candle = (g: Grid, x: number, y: number, z: number): Grid =>
  g.box(x - 1, y, z - 1, x + 1, y, z + 1, "gold:1.25").box(x, y + 1, z, x, y + 3, z, "cream:3").box(x, y + 4, z, x, y + 5, z, "glow:2");
const book = (g: Grid, x: number, y: number, z: number, w: number, d: number, c: string): Grid =>
  g.box(x, y, z, x + w, y, z + d, c).box(x + 1, y + 1, z, x + w, y + 1, z + d, "cream:2.5").box(x, y + 2, z, x + w, y + 2, z + d, c);

export function chair(accent = "red"): Grid {
  const g = new Grid(-6, 0, -7, 6, 24, 6);
  for (const x of [-5, 4]) for (const z of [-5, 4]) g.box(x, 0, z, x, 7, z, "timber:1");
  g.box(-5, 8, -5, 4, 8, 4, "timber:1.5").box(-4, 9, -4, 3, 9, 4, `${accent}:1.75`);
  for (const x of [-5, 4]) g.box(x, 9, -6, x, 22, -5, "timber:1.25");
  return g.box(-5, 20, -6, 4, 22, -5, "timber:2").box(-5, 15, -6, 4, 16, -5, "timber:1.75");
}

export function stool(): Grid {
  const g = new Grid(-6, 0, -6, 6, 14, 6);
  for (const x of [-4, 3]) for (const z of [-4, 3]) g.box(x, 0, z, x, 11, z, "timber:1");
  g.box(-3, 4, -4, 2, 4, -4, "timber:1.5").box(-3, 4, 3, 2, 4, 3, "timber:1.5");
  return disc(g, 0, 0, 5.5, 11, 12, (_, y) => (y === 12 ? "red:1.75" : "timber:1.75"));
}

// 酒場の丸テーブル。seed で、上に載る物が変わる。
export function roundTable(seed = 0): Grid {
  const g = new Grid(-17, 0, -17, 17, 30, 17);
  disc(g, 0, 0, 6, 0, 1, "timber:0.75");
  disc(g, 0, 0, 2.5, 2, 13, x => `timber:${x < 0 ? 1.5 : 1}`);
  disc(g, 0, 0, 14, 14, 14, "timber:0.75");
  disc(g, 0, 0, 15.5, 15, 16, (x, y, z) => (y === 15 ? "timber:1.25" : inDisc(x, z, 14.3) ? plank(x + 40, z, 2.25, seed) : "timber:1.75"));
  candle(g, 0, 17, 0);
  mug(g, -10, 17, 3);
  if (seed % 3) mug(g, 6, 17, -6);
  if (seed % 2) {
    disc(g, 5, 7, 4.2, 17, 17, "cream:2.5");
    g.box(3, 18, 5, 6, 19, 8, "hide:2");
  } else g.box(3, 17, 6, 8, 17, 9, "cream:3").box(4, 18, 7, 5, 18, 8, "red:2");
  return g;
}

// L 字のカウンター。原点は左奥の角。w は横、d は奥行き、leg は左の腕の奥行き
export function bar(w: number, d: number, leg: number): Grid {
  const g = new Grid(-2, 0, -2, w + 2, 36, leg + 2);
  const front = (u: number, y: number) =>
    y < 3 ? "timber:0.5"
    : y > 17 ? "timber:1.25"
    : mod(u, 12) < 2 ? "timber:0.75"
    : mod(u, 12) === 2 || mod(u, 12) === 11 || y === 4 || y === 16 ? "timber:1.25"
    : "timber:1.6";
  g.box(0, 0, 0, w, 18, d, (x, y, z) => front(z === d ? x : z, y)).box(0, 0, d, d, 18, leg, (x, y, z) => front(z === leg ? x : z, y));
  g.box(-2, 19, -2, w + 1, 20, d + 2, (x, y, z) => (y === 20 ? plank(x, z, 2.5) : "timber:1"));
  g.box(-2, 19, d, d + 2, 20, leg + 2, (x, y, z) => (y === 20 ? plank(z, x, 2.5) : "timber:1"));
  g.box(d + 3, 5, d + 3, w, 5, d + 3, "gold:1.75");
  for (const x of [w * 0.2, w * 0.42, w * 0.68, w * 0.72]) mug(g, Math.round(x), 21, 12);
  // 樽口と、量り売りの壺
  const t = Math.round(w * 0.55);
  g.box(t, 21, 5, t + 14, 23, 12, "timber:1").box(t + 1, 24, 6, t + 13, 33, 11, x => `leather:${mod(x, 4) === 0 ? 1 : 2}`);
  for (const x of [t + 3, t + 9]) g.box(x, 25, 12, x + 1, 26, 14, "gold:2").box(x, 27, 13, x + 1, 29, 13, "gold:2.5");
  disc(g, w - 12, 9, 4, 21, 29, (_, y) => `sea:${y > 26 ? 2.75 : 1.75}`);
  return candle(g, 7, 21, leg - 6);
}

const BOTTLES = ["green:2", "red:2", "gold:2", "sea:2", "cream:2.5", "plum:1.5", "hide:1.5"] as const;
const COVERS = ["red", "sea", "green", "hide", "plum"] as const;
// 棚に並べる物。"bottle" は酒瓶、"book" は帳面、"mail" は仕分けの升、"ware" は店の品
export type Goods = "bottle" | "book" | "mail" | "ware";
type ShelfOptions = {
  seed?: number;
  // いちばん下の棚板の高さ。
  y0?: number;
  // 棚板の間。
  step?: number;
  accent?: string;
};
// 壁の棚。w は横、rows は段の数
export function shelf(w: number, rows: number, goods: Goods, { seed = 0, y0 = 0, step = 15, accent = "red" }: ShelfOptions = {}): Grid {
  const h = y0 + rows * step + 2, g = new Grid(0, 0, 0, w, h + 12, 10);
  g.box(0, y0, 0, w, h, 0, x => `timber:${mod(x, 6) === 0 ? 0.25 : 0.75}`);
  for (let r = 0; r <= rows; r++) g.box(0, y0 + r * step, 0, w, y0 + r * step + 1, 8, (_, y, z) => `timber:${z === 8 ? 2 : 1.25}`);
  const bays = Math.max(1, Math.round(w / 42));
  for (let i = 0; i <= bays; i++) {
    const x = Math.round(((w - 1) * i) / bays);
    g.box(x, y0, 0, x + 1, h, 8, "timber:1.5");
  }
  const cols = Math.round(((w - 4) * 1) / 9);
  for (let r = 0; r < rows; r++) {
    const y = y0 + r * step + 2;
    if (goods === "mail") {
      for (let i = 0; i < cols; i++) {
        const x = 3 + i * 9, n = hash(i, r, seed);
        g.box(x + 7, y, 1, x + 7, y + step - 3, 7, "timber:1.25");
        if (n > 0.3) for (let k = 0; k < 1 + n * 3; k++) g.box(x, y + k * 2, 3, x + 5, y + k * 2, 7 + (k & 1), k & 1 ? "rope:2" : "cream:2.75");
        if (n > 0.7) g.set(x + 2, y + 2, 8, "red:2");
      }
      continue;
    }
    for (let x = 3; x < w - 5;) {
      const n = hash(x, r, seed), m = hash(x, r, seed + 9);
      if (goods === "book" || (goods === "ware" && n < 0.34)) {
        const t = 2 + Math.floor(n * 3), k = 8 + Math.floor(m * 4);
        g.box(x, y, 2, x + t - 1, y + k, 6, (_, b) => (b === y + 2 || b === y + k - 2 ? "gold:1.5" : `${COVERS[Math.floor(m * 5)]!}:${1 + n}`));
        x += t + (m > 0.85 ? 4 : 0);
      } else if (goods === "bottle") {
        const c = BOTTLES[Math.floor(n * 7)]!;
        g.box(x, y, 3, x + 2, y + 6, 5, c).box(x + 1, y + 7, 4, x + 1, y + 9, 4, c).set(x + 1, y + 10, 4, "leather:3").box(x, y + 2, 6, x + 2, y + 4, 6, m > 0.4 ? "cream:2.5" : null);
        x += 5;
      } else {
        const c = [`${accent}:2`, "cream:2.5", "gold:2", "sea:2", "hide:2"][Math.floor(m * 5)]!;
        if (n < 0.7) g.box(x, y, 2, x + 6, y + 6, 7, (_, b) => (b === y + 6 ? "rope:2" : c)).box(x + 3, y, 2, x + 3, y + 7, 7, "cream:3");
        else disc(g, x + 3, 5, 3.4, y, y + 7, (_, b) => (b === y + 5 ? "cream:2.5" : c));
        x += 9;
      }
    }
  }
  return g;
}

export function fireplace(): Grid {
  const g = new Grid(-36, 0, -4, 36, 78, 22);
  const stone = (u: number, y: number) => {
    const r = Math.floor(y / 7), o = mod(r, 2) * 6, n = Math.floor((u + 60 + o) / 12);
    return mod(y, 7) === 0 || mod(u + 60 + o, 12) === 0 ? "slate:0.75" : `slate:${q(1.75 + (hash(n, r, 4) - 0.5) * 0.9)}`;
  };
  g.box(-30, 0, 0, 29, 40, 14, (x, y, z) => stone(z === 14 ? x : z, y)).box(-22, 45, 0, 21, 76, 15, (x, y, z) => stone(z === 15 ? x : z, y));
  g.box(-34, 41, 0, 33, 44, 18, (x, y) => `timber:${y === 44 ? 2.25 : mod(x, 9) === 0 ? 0.75 : 1.5}`);
  g.cut(-17, 3, 2, 16, 29, 14, (x, y) => y < 22 || (x + 0.5) ** 2 / 300 + (y - 22) ** 2 / 60 < 1);
  g.box(-17, 3, 1, 16, 29, 1, "slate:0").box(-32, 0, 14, 31, 2, 21, (_, y) => `slate:${y === 2 ? 2.25 : 1}`);
  // 薪と火
  for (const [x, y, z] of [[-12, 3, 6], [-10, 3, 10], [-8, 6, 8]] as const) g.box(x, y, z, x + 21, y + 2, z + 2, a => (hash(a >> 2, y, z) > 0.6 ? "glow:0.25" : "leather:0.75"));
  for (let x = -10; x < 11; x++) {
    const h = Math.round((11 - Math.abs(x)) * (0.7 + hash(x >> 1, 3) * 0.8));
    g.box(x, 9, 8, x, 9 + h, 9, (_, y) => `glow:${y < 12 ? 2 : y > 6 + h ? 0 : 1}`);
  }
  // 棚の上の小物と、壁に掛けた舵輪
  candle(g, -27, 45, 15);
  candle(g, 26, 45, 15);
  for (let a = 0; a < 64; a++) {
    const t = (a / 64) * Math.PI * 2;
    for (const [r, c] of [[10, "timber:2.25"], [9, "timber:1.75"]] as const) g.set(Math.round(Math.cos(t) * r), 61 + Math.round(Math.sin(t) * r), 16, c);
    if (a % 8 === 0) for (let r = 2; r < 14; r++) g.set(Math.round(Math.cos(t) * r), 61 + Math.round(Math.sin(t) * r), 17, r > 10 ? "timber:2.5" : "timber:1.5");
  }
  return g.box(-2, 59, 16, 1, 62, 18, "gold:2");
}

// グランドピアノ。鍵盤は左（-x）。輪郭は、2D の町の絵（client/src/tavern.ts）と同じ形
export function piano(): Grid {
  // 縦の列ごとの、本体の奥と手前の端（2D の町の px）。
  const cols: readonly (readonly [number, number])[] = [
    ...Array.from({ length: 11 }, () => [0, 34] as const), [0, 33], [0, 32], [0, 30], [0, 27], [0, 23], [0, 19], [0, 15], [0, 12], [1, 8],
  ];
  const k = 23 / 16, g = new Grid(-34, 0, -25, 34, 58, 27);
  const has = (x: number, z: number): boolean => {
    const c = x < -22 ? ([0, 34] as const) : cols[Math.floor((x + 22) / (2 * k))];
    return c !== undefined && z + 24 >= c[0] * k && z + 24 <= c[1] * k;
  };
  for (const [x, z] of [[-26, -20], [-26, 20], [24, -20]] as const) g.box(x, 0, z, x + 3, 13, z + 3, (_, y) => (y < 2 ? "gold:2" : "dark:1"));
  for (let x = -22; x < 36; x++) for (let z = -25; z < 27; z++) if (has(x, z)) {
    const edge = !has(x - 1, z) || !has(x + 1, z) || !has(x, z - 1) || !has(x, z + 1);
    g.box(x, 14, z, x, edge ? 23 : 15, z, (_, y) => (y === 23 ? "dark:2.25" : y === 14 ? "dark:0.5" : "dark:1.25"));
    if (!edge) g.set(x, 19, z, mod(z, 3) === 0 ? "gold:2.25" : "gold:1.25");
  }
  // 鍵盤
  g.box(-32, 14, -24, -23, 17, 25, "dark:1.25").box(-31, 18, -22, -26, 18, 23, (_, __, z) => (mod(z, 3) === 0 ? "steel:1.75" : "cream:3"));
  g.box(-32, 18, -24, -23, 20, -23, "dark:1.75").box(-32, 18, 24, -23, 20, 25, "dark:1.75").box(-25, 18, -22, -23, 22, 23, "dark:1.5");
  for (let z = -21; z < 23; z++) if ([0, 1, 3, 4, 6, 7].includes(mod(z + 21, 12)) && mod(z, 2)) g.box(-29, 19, z, -26, 19, z, "dark:0.25");
  // 開いた蓋。奥を軸に上げる
  for (let x = -20; x < 36; x++) for (let z = -25; z < 27; z++) if (has(x, z)) {
    const y = 25 + Math.round((z + 24) * 0.62), at = Math.round(-24 + (z + 24) * 0.72);
    g.set(x, y, at, "dark:1.75").set(x, y + 1, at, "dark:1");
  }
  // 蓋の支え棒と、譜面台
  return g.box(6, 20, 12, 6, 47, 12, "gold:1.75").box(-22, 24, -12, -21, 33, 12, (_, y, z) =>
    y > 25 && y < 32 && Math.abs(z) < 10 && Math.abs(z) > 0 ? (mod(y, 2) && mod(z, 5) ? "cream:2" : "cream:3") : "dark:1.5");
}

export function plant(seed = 0): Grid {
  const g = new Grid(-13, 0, -13, 13, 42, 13);
  disc(g, 0, 0, 6, 0, 9, (_, y) => `hide:${y === 9 ? 2 : y === 6 ? 0.75 : 1.4}`);
  disc(g, 0, 0, 5, 10, 10, "soil:0.5");
  g.box(-1, 11, -1, 0, 20, 0, "leather:1.5");
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4 + seed, len = 6 + hash(i, seed) * 6, y = 15 + i * 1.5;
    for (let r = 0; r < len; r++) {
      const t = r / len, x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r), h = Math.round(y + Math.sin(t * 2.6) * 6), wide = t > 0.2 && t < 0.8 ? 1 : 0;
      g.box(x, h, z, x + wide, h, z + wide, `grass:${q(1 + t + hash(i, 5) * 0.6)}`);
    }
  }
  return g;
}

// 敷物。w と d は半分の大きさ
export function rug(w: number, d: number, c: string, trim = "gold:2"): Grid {
  const g = new Grid(-w - 2, 0, -d, w + 2, 1, d);
  g.box(-w, 0, -d, w, 0, d, (x, _, z) => {
    const e = Math.min(w - Math.abs(x), d - Math.abs(z)), k = Math.abs(mod(x, 16) - 8) + Math.abs(mod(z, 16) - 8);
    if (e === 2 || e === 3) return trim;
    if (e < 2) return `${c}:1`;
    return k < 4 ? trim : k < 6 ? `${c}:1` : `${c}:${q(1.75 + (hash(x >> 2, z >> 2) - 0.5) * 0.4)}`;
  });
  for (let z = -d; z <= d; z += 2) g.set(-w - 1, 0, z, "cream:2").set(w + 1, 0, z, "cream:2");
  return g;
}

// 作業場の机 1 マス。光る水晶板・帳面・灯り。向かい側と背を合わせて並べる
export function desk(seed = 0, accent = "red"): Grid {
  const g = new Grid(-12, 0, -12, 12, 36, 12);
  for (const x of [-10, 9]) g.box(x, 0, -9, x + 1, 13, 9, (_, y, z) => (Math.abs(z) > 7 || y > 10 ? "timber:1" : null));
  g.box(-10, 9, -9, 9, 13, -8, "timber:0.75").box(-11, 14, -11, 11, 15, 10, (x, y, z) => (y === 15 ? plank(x + 60, z, 2.25, seed) : "timber:1"));
  // 水晶板は、枠に立てて手前へ光る
  const crystal: PaintAt = (x, y, z): Paint =>
    x === -8 || x === 6 || y === 18 || y === 29 ? "gold:1.5"
    : z === -6 ? (mod(y, 3) === 0 && x < 4 - hash(y, seed) * 7 && x > -7 ? "cream:3" : "sea:3")
    : "slate:1";
  g.box(-7, 16, -8, 5, 17, -5, "slate:1.5").box(-8, 18, -7, 6, 29, -6, crystal);
  g.box(-6, 16, 1, 3, 16, 7, "cream:2.5").box(-2, 16, 1, -2, 16, 7, "rope:1");
  for (const z of [3, 5]) g.box(-5, 16, z, -4, 16, z, "leather:1.5").box(0, 16, z, 2, 16, z, "leather:1.5");
  if (seed % 2) mug(g, 6, 16, 4);
  else book(g, 5, 16, 3, 4, 5, `${accent}:1.75`);
  return g.box(8, 16, -8, 10, 16, -6, "gold:1.5").box(9, 17, -7, 9, 21, -7, "gold:1.5").box(7, 22, -9, 11, 25, -5, (_, y) => (y === 25 ? "gold:2" : "glow:1.75"));
}

// 店先の売り台。w は横の半分の大きさ。天秤と帳面が載る
export function counter(w: number, accent = "red"): Grid {
  const g = new Grid(-w, 0, -9, w, 34, 9);
  g.box(-w, 0, -7, w - 1, 18, 7, (x, y) => (y < 2 ? "timber:0.5" : y > 15 ? "timber:1.75" : mod(x, 11) < 2 ? "timber:0.75" : `${accent}:1.25`));
  g.box(-w, 19, -9, w - 1, 20, 9, (x, y, z) => (y === 20 ? plank(x + 60, z, 2.5) : "timber:1"));
  g.box(-w + 6, 21, -3, -w + 12, 21, 2, "gold:1.5").box(-w + 9, 22, -1, -w + 9, 31, -1, "gold:2").box(-w + 3, 31, -1, -w + 15, 31, -1, "gold:2.25");
  for (const x of [-w + 3, -w + 15]) g.box(x, 27, -1, x, 30, -1, "gold:1").box(x - 2, 26, -3, x + 2, 26, 1, "gold:2");
  book(g, 2, 21, -3, 9, 6, "sea:1.75");
  return g.box(w - 8, 21, -4, w - 4, 24, 0, "hide:1.75").box(w - 7, 25, -3, w - 5, 28, -1, "grass:2").set(w - 6, 29, -2, "red:3");
}

// 展示室の硝子の台。kind 0 は船の模型、1 は杯と磨いた珠
export function showcase(kind: 0 | 1 = 0, accent = "red"): Grid {
  const g = new Grid(-22, 0, -10, 22, 44, 10);
  g.box(-20, 0, -8, 19, 15, 8, (x, y) => (y < 2 || y > 13 ? "timber:1.75" : mod(x, 13) < 2 ? "timber:0.75" : "timber:1.4"));
  g.box(-21, 16, -9, 20, 17, 9, "gold:1.5").box(-19, 18, -7, 18, 18, 7, `${accent}:1.5`);
  for (const x of [-21, 20]) for (const z of [-9, 9]) g.box(x, 18, z, x, 35, z, "gold:1.75");
  g.box(-21, 36, -9, 20, 36, 9, (x, _, z) => (x === -21 || x === 20 || Math.abs(z) === 9 ? "gold:2" : null));
  if (kind === 0) {
    for (let x = -13; x < 14; x++) {
      const w = Math.round(3.4 * (1 - Math.abs(x / 14) ** 3));
      g.box(x, 20, -w, x, 23 + (Math.abs(x) > 10 ? 1 : 0), w, (_, y) => (y === 23 ? "timber:2.5" : "timber:1.25"));
    }
    g.box(-2, 24, 0, -2, 34, 0, "timber:1.5");
    for (let i = 0; i < 9; i++) g.box(-1 + i, 25, 0, -1 + i, 33 - i, 0, "cream:3");
    for (let i = 0; i < 6; i++) g.box(-4 - i, 25, 0, -4 - i, 31 - i, 0, `${accent}:2`);
    return g;
  }
  disc(g, -10, 0, 3.4, 19, 20, "gold:1.5");
  g.box(-11, 21, -1, -10, 24, 0, "gold:2");
  disc(g, -10, 0, 4.4, 25, 31, (x, y, z) => (y === 31 && inDisc(x + 10, z, 3) ? "gold:0.75" : "gold:2.25"));
  for (let y = -5; y < 6; y++) disc(g, 8, 0, Math.sqrt(30 - y * y), 25 + y, 25 + y, `sea:${y > 2 ? 3 : 2}`);
  return disc(g, 8, 0, 4, 19, 19, "gold:1.75");
}

// 壁に掛ける旗。h は布の長さ
export function banner(c = "red", h = 40): Grid {
  const g = new Grid(-10, 0, 0, 10, h + 3, 3);
  g.box(-10, h, 1, 9, h + 1, 2, "gold:1.75");
  for (let x = -8; x < 8; x++) {
    const cut = Math.max(0, 6 - Math.abs(Math.abs(x + 0.5) - 4));
    g.box(x, cut, 1, x, h - 1, 1, (_, y) => (y > h - 4 || x === -8 || x === 7 ? "gold:2" : Math.abs(x + 0.5) + Math.abs(y - h * 0.58) < 6 ? "gold:2.25" : `${c}:${mod(x, 5) === 0 ? 1.25 : 1.85}`));
  }
  return g;
}

// 壁の海図。航路は、資源の入り口を表す（WORLD_CONCEPT.md）
export function chart(w = 74, h = 40): Grid {
  const g = new Grid(0, 0, 0, w, h, 3);
  const land = (x: number, y: number) => hash(x >> 3, y >> 3, 3) * 0.5 + 0.5 * Math.sin(x / 9 + 1) * Math.cos(y / 7) > 0.36 || x < 9 + Math.sin(y / 5) * 4;
  g.box(0, 0, 0, w, h, 2, (x, y, z) => {
    const e = Math.min(x, y, w - x, h - y);
    if (e < 2) return "timber:1.75";
    if (e === 2) return "gold:1.5";
    if (z < 2) return "timber:1";
    if (land(x, y)) return land(x + 1, y) && land(x, y + 1) && land(x - 1, y) && land(x, y - 1) ? "rope:2.25" : "leather:1.5";
    return mod(x, 12) === 0 || mod(y, 12) === 0 ? "mist:2.25" : "mist:2.75";
  });
  for (const [a, b, c, d] of [[12, 12, 52, 30], [12, 12, 62, 10], [12, 12, 34, 34]] as const) {
    for (let i = 0; i <= 40; i++) if (mod(i, 4) < 2) g.set(Math.round(a + ((c - a) * i) / 40), Math.round(b + ((d - b) * i) / 40 + Math.sin((i / 40) * Math.PI) * 4), 3, "red:2");
  }
  for (const [x, y] of [[12, 12], [52, 30], [62, 10], [34, 34]] as const) g.box(x - 1, y - 1, 3, x + 1, y + 1, 3, "red:2.5");
  return g;
}

export function wallLamp(): Grid {
  const g = new Grid(-4, 0, 0, 4, 18, 9);
  return g.box(-1, 4, 0, 0, 14, 1, iron).box(-1, 13, 2, 0, 14, 6, iron)
    .box(-3, 3, 3, 2, 10, 8, (x, y, z) => (y === 3 || y === 10 || ((x === -3 || x === 2) && (z === 3 || z === 8)) ? iron : "glow:1.5"));
}

// 部屋の扉。床から立つ板戸と石の枠
export function roomDoor(c = "timber"): Grid {
  const g = new Grid(-14, 0, 0, 14, 44, 3);
  const arch = (y: number, r: number) => (y > 28 ? Math.sqrt(Math.max(0, 1 - ((y - 28) / r) ** 2)) : 1);
  for (let x = -13; x < 13; x++) for (let y = 0; y < 43; y++) {
    const dx = Math.abs(x + 0.5);
    if (dx >= 13 * arch(y, 14.5)) continue;
    const board = dx < 10 * arch(y, 11.5) && y < 40;
    g.box(x, y, 0, x, y, board ? 1 : 2,
      !board ? `lime:${mod(y, 8) === 0 ? 1.25 : 2.25}`
      : y === 9 || y === 27 ? iron
      : c === "timber" ? planks(x + 40, y)
      : `${c}:${mod(x, 4) === 0 ? 0.75 : 1.75}`);
  }
  return g.box(6, 17, 2, 7, 19, 3, "gold:2.25");
}

// 見本（PR #11 の fittings.js）の石柱と掲示板。
export function column(h: number): Grid {
  const g = new Grid(-9, 0, -9, 8, h, 8);
  g.box(-8, 0, -8, 7, 3, 7, (_, y) => `lime:${y === 3 ? 2.75 : 1.5}`); disc(g, 0, 0, 7, 4, 6, "lime:2.25");
  for (let y = 7; y < h - 8; y++) for (let x = -6; x < 6; x++) for (let z = -6; z < 6; z++) if (Math.hypot(x + 0.5, z + 0.5) < 5.4) g.set(x, y, z, `lime:${mod(Math.floor(Math.atan2(z + 0.5, x + 0.5) * 5), 3) === 0 ? 1.5 : 2.4}`);
  disc(g, 0, 0, 7, h - 8, h - 6, "gold:1.75"); return g.box(-8, h - 5, -8, 7, h, 7, (_, y) => `lime:${y > h - 2 ? 2.75 : 1.75}`);
}
export function boardFrame(w: number, h: number): Grid {
  const g = new Grid(-w - 3, 0, -1, w + 3, h + 8, 4);
  g.box(-w - 2, 0, 0, w + 1, h + 3, 2, (x, y) => (Math.min(x + w + 2, w + 1 - x, y, h + 3 - y) < 3 ? (y > h ? "timber:2.5" : "timber:1.75") : "board:0.75"));
  for (let x = -w; x < w; x++) if (Math.abs(mod(x, 14) - 7) < 4) g.box(x, h + 4, 1, x, h + 7 - Math.abs(mod(x, 14) - 7), 2, "gold:2");
  return g;
}
