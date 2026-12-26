import { type Grid, type Paint, type PaintAt, hash, mod, q } from "./grid";
import { type BrickOptions, brick, iron, planks } from "./pieces";

// 建物の部品。壁の 4 面を同じ書き方で扱い、窓・扉・列柱・日よけ・瓦を組み合わせて建てる。部屋の壁と家具にも使う。
// 様式は、石灰岩の腰と隅石、日に焼けた漆喰、尖ったアーチ、浅い赤瓦（WORLD_CONCEPT.md の海洋共和国の港町）。
// 見本（docs/design/voxel/src/kit.js）を写したもの。形を変えるときは、先に見本を直す。
export { iron, mod, planks, q };

// 建物の外側の四角。両端を含む。
export type Block = { readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number };
// 壁の向き。S = 正面（+z）、N = 奥（-z）、E = 右（+x）、W = 左（-x）。
export type SideName = "S" | "N" | "E" | "W";
// 壁の 1 面。u は壁に沿った向き、d は外へ出る量（0 が壁の表、負は中）。
export type Side = {
  readonly s: SideName;
  // 壁の両端と真ん中の u。
  readonly u0: number;
  readonly u1: number;
  readonly mid: number;
  readonly put: (u: number, y: number, d: number, c: Paint) => void;
  readonly cut: (u: number, y: number, d: number) => void;
  // 両端を含む箱。c の関数には (u, y, d) を渡す。u0 は小数でもよい（四捨五入する）。
  readonly box: (u0: number, y0: number, d0: number, u1: number, y1: number, d1: number, c: Paint | PaintAt) => Side;
};
// 壁の面の色。(u, y) から決める。
export type Skin = (u: number, y: number) => Paint;

export function side(g: Grid, b: Block, s: SideName): Side {
  const at = {
    S: (u: number, y: number, d: number) => [u, y, b.z1 + d] as const,
    N: (u: number, y: number, d: number) => [u, y, b.z0 - d] as const,
    E: (u: number, y: number, d: number) => [b.x1 + d, y, u] as const,
    W: (u: number, y: number, d: number) => [b.x0 - d, y, u] as const,
  }[s];
  const front = s === "S" || s === "N", u0 = front ? b.x0 : b.z0, u1 = front ? b.x1 : b.z1;
  const f: Side = {
    s, u0, u1, mid: (u0 + u1 + 1) / 2,
    put: (u, y, d, c) => { g.set(...at(u, y, d), c); },
    cut: (u, y, d) => { g.del(...at(u, y, d)); },
    box(a, y0, d0, z, y1, d1, c) {
      for (let u = Math.round(a); u <= z; u++) for (let y = y0; y <= y1; y++) for (let d = d0; d <= d1; d++) f.put(u, y, d, typeof c === "function" ? c(u, y, d) : c);
      return f;
    },
  };
  return f;
}
export const sides = (g: Grid, b: Block, list: readonly SideName[] = ["S", "N", "E", "W"]): Side[] => list.map(s => side(g, b, s));

// 石灰岩の石積み
export const lime = (u: number, y: number, seed = 0, base = 2, o: BrickOptions = {}): string =>
  brick("lime", u, y, { w: 14, h: 7, seed, base, ...o }) ?? `lime:${Math.max(0.5, base - 1)}`;
// 漆喰。塊の濃淡と、下の方だけ剥がれて見える煉瓦
export const plaster = (mat: string, seed: number) => (u: number, y: number): string => {
  const a = hash(u >> 3, y >> 2, seed), bare = y < 30 && hash(u >> 4, y >> 3, seed + 5) > 0.86 && hash(u >> 2, y >> 1, seed + 6) > 0.25;
  return bare ? brick("hide", u, y, { w: 8, h: 4, seed, base: 1.4 }) ?? "hide:0.5" : `${mat}:${q(2 + (a > 0.8 ? 0.25 : a < 0.14 ? -0.25 : 0))}`;
};

type WallsOptions = {
  mat?: string;
  seed?: number;
  // 腰の石の高さ。0 なら付けない。
  plinth?: number;
  // 角の石を積むか。
  quoin?: boolean;
  // 壁の厚み。
  t?: number;
  // 石の帯を回す高さ。
  courses?: readonly number[];
  // 壁の色。渡さなければ、mat の漆喰（"lime" なら石積み）。
  paint?: Skin | undefined;
};
// 壁 4 面。中は空洞のまま（外からは見えない）
export function walls(g: Grid, b: Block, y0: number, y1: number, { mat = "ochre", seed = 1, plinth = 10, quoin = true, t = 5, courses = [], paint }: WallsOptions = {}): Grid {
  const skin: Skin = paint ?? (mat === "lime" ? (u, y) => lime(u, y, seed) : plaster(mat, seed));
  for (const f of sides(g, b)) {
    for (let u = f.u0; u <= f.u1; u++) for (let y = y0; y <= y1; y++) {
      const e = Math.min(u - f.u0, f.u1 - u), row = Math.floor(y / 7), long = mod(row, 2) ? 8 : 5;
      f.put(u, y, 0, quoin && e < long ? `lime:${mod(y, 7) === 0 || e === long - 1 ? 1.25 : q(2.25 + (hash(row, seed) - 0.5) * 0.5)}` : skin(u, y));
      for (let d = 1; d < t; d++) f.put(u, y, -d, `${mat}:1`);
    }
    if (plinth) f.box(f.u0 - 1, y0, 1, f.u1 + 1, y0 + plinth, 1, (u, y) => (y === y0 + plinth ? "lime:2.75" : lime(u, y, seed + 2, 1.75)));
    for (const y of courses) f.box(f.u0 - 1, y, 1, f.u1 + 1, y + 2, 1, (_, v) => `lime:${v === y + 2 ? 2.75 : v === y ? 1.25 : 2}`);
  }
  return g;
}
// 軒を支える持ち送りと蛇腹
export function cornice(g: Grid, b: Block, y: number, out = 3): void {
  for (const f of sides(g, b)) {
    f.box(f.u0 - out, y, 1, f.u1 + out, y + 1, out, (_, v) => `lime:${v === y + 1 ? 2.75 : 1.75}`);
    for (let u = f.u0 + 2; u < f.u1 - 2; u += 7) f.box(u, y - 4, 1, u + 2, y - 1, 2, (_, v) => `lime:${v < y - 2 ? 1.25 : 2}`);
  }
}

// 穴の形。"round" は半円、"point" は先の尖った船底形、"flat" は四角
export type HoleKind = "round" | "point" | "flat";
const hole = (cu: number, y0: number, w: number, h: number, kind: HoleKind) => (u: number, y: number): boolean => {
  const dx = Math.abs(u + 0.5 - cu), r = w / 2;
  if (y < y0 || y >= y0 + h || dx > r) return false;
  if (kind === "flat") return true;
  const rise = kind === "point" ? w * 0.72 : r, t = (y + 0.5 - (y0 + h - rise)) / rise;
  return t <= 0 || (kind === "point" ? dx <= r * (1 - t ** 1.7) + 0.35 : dx * dx + (t * r) ** 2 <= r * r + 0.5);
};
// 穴の奥の色。du は穴の真ん中からの横のずれ、dy は穴の下の端からの高さ。u と y は壁の上の場所。null なら塗らない（素通し）。
export type Inside = (du: number, dy: number, u: number, y: number) => Paint;
type OpeningOptions = {
  w?: number;
  h?: number;
  kind?: HoleKind;
  // 奥の面までの深さ。
  depth?: number;
  // 縁石の太さ。0 なら付けない。
  rim?: number;
  inside: Inside;
  // 縁石の素材。
  frame?: string;
};
// 壁に、縁石つきの穴をあける。cu は穴の真ん中、y0 は下の端
export function opening(f: Side, cu: number, y0: number, { w = 12, h = 20, kind = "round", depth = 2, rim = 2, inside, frame = "lime" }: OpeningOptions): void {
  const a = hole(cu, y0, w, h, kind), b = hole(cu, y0, w + rim * 2, h + rim, kind);
  for (let u = Math.floor(cu - w / 2 - rim); u <= cu + w / 2 + rim; u++) for (let y = y0; y < y0 + h + rim; y++) {
    if (a(u, y)) {
      for (let d = 1; d > -depth; d--) f.cut(u, y, d);
      f.put(u, y, -depth, inside(u - Math.floor(cu), y - y0, u, y));
    } else if (rim && b(u, y)) f.put(u, y, 1, `${frame}:${mod(Math.floor(y / 5) + (u < cu ? 0 : 1), 2) ? 2.5 : 2}`);
  }
}

type WinOptions = {
  w?: number;
  h?: number;
  kind?: HoleKind;
  // 鎧戸の素材。渡さなければ付けない。
  shut?: string | undefined;
  // 花の箱。
  box?: boolean;
  // 灯りのつかない窓。
  dark?: boolean;
  balcony?: boolean;
  // 右の鎧戸を、開いて手前に出す。
  half?: boolean;
};
// 窓。cu は真ん中、y0 は下の端
export function win(f: Side, cu: number, y0: number, { w = 10, h = 18, kind = "round", shut, box = false, dark = false, balcony = false, half = false }: WinOptions = {}): void {
  const glass = dark ? "sea" : "pane";
  opening(f, cu, y0, { w, h, kind, inside: (u, y) => (u === 0 || (u === -1 && w > 11) || mod(y, 7) === 6 ? "timber:1" : `${glass}:${dark ? 0.75 : u + y > h * 0.6 ? 2 : 1.25}`) });
  f.box(cu - w / 2 - 3, y0 - 2, 1, cu + w / 2 + 2, y0 - 1, 3, (_, y) => `lime:${y === y0 - 1 ? 2.75 : 1.5}`);
  if (shut) for (const s of [-1, 1]) {
    const a = s < 0 ? cu - w / 2 - 2 - w * 0.5 : cu + w / 2 + 2, z = a + w * 0.5 - 1, top = y0 + h - 1 - (kind === "flat" ? 0 : 3);
    if (half && s > 0) f.box(a, y0, 1, a + 1, top, w * 0.5, (_, y) => `${shut}:${mod(y, 3) === 0 ? 0.75 : 1.75}`);
    else f.box(a, y0, 1, z, top, 1, (u, y) => `${shut}:${u === Math.round(a) || u >= z - 0.5 || y === top || y === y0 ? 2 : mod(y, 3) === 0 ? 0.75 : 1.5}`);
  }
  if (box) {
    f.box(cu - w / 2 - 1, y0 - 4, 2, cu + w / 2, y0, 5, (_, y) => `hide:${y === y0 ? 1.75 : 1}`);
    for (let i = 0; i < w; i += 2) {
      const u = cu - w / 2 + i, t = Math.floor(hash(i, Math.floor(cu), y0) * 3);
      f.box(u, y0 + 1, 3, u + 1, y0 + 2 + t, 4, `grass:${1 + hash(i, 4)}`);
      if (i % 3 !== 1) f.box(u, y0 + 2 + t, 4, u + 1, y0 + 3 + t, 5, hash(i, Math.floor(cu)) > 0.4 ? "red:3" : "cream:3");
      if (hash(i, 9) > 0.5) f.box(u, y0 - 6, 6, u, y0 - 1, 6, "grass:1.5");
    }
  }
  if (balcony) rail(f, cu - w / 2 - 6, cu + w / 2 + 5, y0 - 3, 8);
}
// 露台と手すり。a と z は両端の u、y は床の高さ、out は張り出す量
export function rail(f: Side, a: number, z: number, y: number, out: number): void {
  f.box(a, y - 2, 1, z, y, out, (_, v) => `lime:${v === y ? 2.75 : 1.75}`);
  for (const u of [a + 3, z - 4]) f.box(u, y - 7, 1, u + 2, y - 3, 4, "lime:1.5");
  for (let u = Math.round(a); u <= z; u++) for (let d = 1; d <= out; d++) {
    if (d < out && u > a && u < z) continue;
    f.put(u, y + 9, d, "lime:2.75");
    f.put(u, y + 8, d, "lime:2");
    if (mod(d === out ? u - Math.round(a) : d, 4) < 2) f.box(u, y + 1, d, u, y + 7, d, "lime:2.25");
  }
}

type DoorOptions = {
  w?: number;
  h?: number;
  // 下の端の高さ。
  y?: number;
  kind?: HoleKind;
  // 板の素材。渡さなければ、木の板。
  mat?: string | undefined;
  // 前の石段の数。
  steps?: number;
};
export function door(f: Side, cu: number, { w = 18, h = 34, y = 0, kind = "round", mat, steps = 2 }: DoorOptions = {}): void {
  opening(f, cu, y, {
    w, h, kind, depth: 3, rim: 3,
    inside: (u, v) => (v === 7 || v === h - 13 ? iron : u === 0 ? "timber:0.25" : (u === 2 || u === -2) && v > 13 && v < 17 ? "gold:2" : mat ? `${mat}:${mod(u, 4) === 0 ? 0.75 : 1.75}` : planks(u + 40)),
  });
  for (let i = 0; i < steps; i++) f.box(cu - w / 2 - 5 - i * 2, y, 2 + i * 3, cu + w / 2 + 4 + i * 2, y + steps - 1 - i, 4 + i * 3, (_, v) => `lime:${v === y + steps - 1 - i ? 2.5 : 1.5}`);
}

type ArcadeOptions = { h?: number; kind?: HoleKind; depth?: number; pier?: number; inside?: Inside };
// 列柱廊。a から z までに n 個のアーチを並べる。奥に暗がりを作り、足元に品物を見せる
export function arcade(f: Side, a: number, z: number, y0: number, n: number, { h = 34, kind = "round", depth = 9, pier = 5, inside }: ArcadeOptions = {}): void {
  const step = (z - a + 1) / n, dark: Inside = (_, y) => (y > h * 0.62 ? "timber:0.25" : y < 12 ? "leather:0.75" : "leather:0.25");
  for (let i = 0; i < n; i++) opening(f, Math.round(a + step * (i + 0.5)), y0, { w: Math.floor(step - pier), h, kind, depth, rim: 2, inside: inside ?? dark });
  for (let i = 0; i <= n; i++) {
    const u = Math.round(a + step * i);
    for (const [y, c] of [[y0, 2.5], [y0 + 1, 1.75], [y0 + Math.floor(h * 0.5), 2.75]] as const) f.box(u - pier / 2, y, 1, u + pier / 2 - 1, y + 1, 2, `lime:${c}`);
  }
}
// 縞の日よけ。裾は波形
export function awning(f: Side, a: number, z: number, y: number, out: number, [c1, c2]: readonly [string, string]): void {
  for (let u = Math.round(a); u <= z; u++) {
    const c = mod(Math.floor((u - Math.round(a)) / 5), 2) ? c1 : c2, e = mod(u - Math.round(a), 5);
    for (let d = 1; d <= out; d++) f.put(u, y - (d >> 1), d, c);
    f.box(u, y - (out >> 1) - (e === 0 || e === 4 ? 2 : 3), out + 1, u, y - (out >> 1), out + 1, c);
  }
  for (const u of [a + 1, z - 1]) for (let d = 1; d < out; d++) f.put(Math.round(u), y - (out >> 1) - 1, d, iron);
}
// 壁から下げる灯り
export function lantern(f: Side, u: number, y: number): void {
  f.box(u, y + 9, 1, u, y + 10, 5, iron).box(u - 1, y, 3, u + 1, y + 7, 5, (_, v) => (v === y || v === y + 7 ? iron : "glow:1.5"));
  f.put(u, y + 8, 4, iron);
}
// 壁から突き出す吊り看板。art は上の行から並べた 12×12 の絵で、g = 金、w = 白、b = 青、r = 赤、"." = 地の色
const HANGING_INK: Readonly<Record<string, string>> = { g: "gold:2.5", w: "cream:3", b: "sea:2", r: "red:2" };
export function hanging(f: Side, u: number, y: number, art: readonly string[], bg = "timber:1.25"): void {
  f.box(u, y + 15, 1, u + 1, y + 16, 18, iron);
  for (let i = 0; i < 13; i++) for (let j = 0; j < 14; j++) {
    const edge = i === 0 || i === 12 || j === 0 || j === 13, c = art[12 - j]?.[i - 1];
    for (const k of [0, 1]) f.put(u + k, y + j, 4 + i, edge ? "gold:1.5" : c && c !== "." ? HANGING_INK[c] : bg);
  }
}

// 丸瓦の色。u は軒に沿った向き、r は軒からの段
export const tileOf = (mat: string, seed: number) => (u: number, r: number): string => {
  const e = mod(u, 5), n = hash(Math.floor(u / 5), r >> 1, seed);
  return `${mat}:${q(e === 0 ? 0.85 : 1.6 + (e === 2 || e === 3 ? 0.45 : 0) + (n > 0.82 ? 0.5 : n < 0.16 ? -0.4 : 0) + (r === 0 ? 0.25 : 0))}`;
};
type HipOptions = {
  mat?: string;
  // 軒を壁から出す量。
  out?: number;
  // 瓦 1 段ごとに、内へ入る量と上がる量。
  run?: number;
  rise?: number;
  seed?: number;
  // 途中で平らに止める段。
  top?: number;
};
// 寄せ棟。四方の軒から内へ登る。返すのは、登り終えたところの高さと四角
export function hip(g: Grid, b: Block, y: number, { mat = "red", out = 6, run = 3, rise = 2, seed = 1, top = 99 }: HipOptions = {}): Block & { readonly y: number } {
  const t = tileOf(mat, seed);
  let r = 0, X0 = b.x0 - out, X1 = b.x1 + out, Z0 = b.z0 - out, Z1 = b.z1 + out;
  g.box(X0, y - 1, Z0, X1, y - 1, Z1, (x, _, z) => (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 ? `timber:${mod(x + z, 6) < 2 ? 0.5 : 1.25}` : null));
  for (; r < top && X1 - X0 >= 1 && Z1 - Z0 >= 1; r++, X0 += run, X1 -= run, Z0 += run, Z1 -= run) {
    const last = X1 - X0 < run * 2 || Z1 - Z0 < run * 2;
    for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) {
      const ex = Math.min(x - X0, X1 - x), ez = Math.min(z - Z0, Z1 - z), e = Math.min(ex, ez);
      // 上の段に隠れるところは飛ばす
      if (e > run && !last && r !== top - 1) { x = X1 - run - 1; continue; }
      const c = last ? `${mat}:2.5` : Math.abs(ex - ez) < 1.5 && e <= run ? `${mat}:2.5` : t(ex < ez ? z + 500 : x + 500, r);
      for (let k = 0; k < rise; k++) g.set(x, y + r * rise + k, z, c);
    }
  }
  return { y: y + r * rise, x0: X0, x1: X1, z0: Z0, z1: Z1 };
}
type GableOptions = { mat?: string; wall?: string; out?: number; run?: number; rise?: number; seed?: number; along?: "x" | "z" };
// 切り妻。棟は x の向き（along = "z" で奥行きの向き）。返すのは、棟の高さ
export function gable(g: Grid, b: Block, y: number, { mat = "red", wall = "ochre", out = 5, run = 3, rise = 2, seed = 1, along = "x" }: GableOptions = {}): number {
  const t = tileOf(mat, seed), skin = plaster(wall, seed), ax = along === "x";
  const a0 = ax ? b.z0 : b.x0, a1 = ax ? b.z1 : b.x1, l0 = ax ? b.x0 : b.z0, l1 = ax ? b.x1 : b.z1;
  const set = (l: number, yy: number, a: number, c: string) => (ax ? g.set(l, yy, a, c) : g.set(a, yy, l, c));
  let r = 0, A = a0 - out, Z = a1 + out;
  for (; Z >= A; r++, A += run, Z -= run) {
    // 妻の壁
    for (let a = Math.max(a0, A + run); a <= Math.min(a1, Z - run); a++) for (let k = 0; k < rise; k++) for (let d = 0; d < 3; d++) {
      const c = skin(a + 60, y + r * rise + 40);
      set(l0 + d, y + r * rise + k, a, c);
      set(l1 - d, y + r * rise + k, a, c);
    }
    // 瓦
    for (let l = l0 - 4; l <= l1 + 4; l++) for (let k = 0; k <= rise; k++) for (let i = 0; i <= run; i++) {
      const c = l < l0 - 2 || l > l1 + 2 ? `lime:${k ? 2.25 : 1.5}` : Z - A <= run * 2 ? `${mat}:2.5` : t(l + 500, r);
      if (A + i <= Z) set(l, y + r * rise + k - 1, A + i, c);
      if (Z - i >= A) set(l, y + r * rise + k - 1, Z - i, c);
    }
  }
  return y + r * rise;
}
// 円い塔の壁。t は厚み。paint(u, y, face) の u は円周に沿った向き、face は表の面か。null は塗らない
export function ring(g: Grid, cx: number, cz: number, r: number, y0: number, y1: number, paint: (u: number, y: number, face: boolean) => Paint, t = 4): void {
  const R = Math.ceil(r);
  for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) {
    const d = Math.hypot(x + 0.5, z + 0.5);
    if (d > r || d < r - t) continue;
    const u = Math.floor((Math.atan2(x + 0.5, z + 0.5) + Math.PI) * r);
    for (let y = y0; y <= y1; y++) g.set(cx + x, y, cz + z, paint(u, y, d > r - 1.3));
  }
}
// 丸屋根。背の比を h で決める
export function dome(g: Grid, cx: number, cz: number, r: number, y: number, h: number, mat = "bronze"): void {
  for (let k = 0; k < h; k++) {
    const s = r * Math.sqrt(1 - (k / h) ** 2), R = Math.ceil(s);
    for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x + 0.5, z + 0.5);
      if (d > s || (d < s - 5 && k < h - 3)) continue;
      const a = Math.floor((Math.atan2(x + 0.5, z + 0.5) + Math.PI) * 16 / (Math.PI * 2) * 4);
      g.set(cx + x, y + k, cz + z, `${mat}:${q(mod(a, 4) === 0 ? 2.5 : 1.25 + (k / h) * 0.75 + (hash(a, k >> 2, 3) - 0.5) * 0.4)}`);
    }
  }
}
// 煙突。x と z は左奥の角
export function chimney(g: Grid, x: number, z: number, y0: number, y1: number): void {
  g.box(x, y0, z, x + 7, y1, z + 7, (a, y, c) => brick("hide", a + c, y, { w: 7, h: 4, base: 1.4 }) ?? "hide:0.5");
  g.box(x - 1, y1 - 8, z - 1, x + 8, y1 - 7, z + 8, "lime:2").box(x - 2, y1 - 1, z - 2, x + 9, y1, z + 9, "lime:2.25");
  g.box(x - 1, y1 + 1, z - 1, x + 8, y1 + 3, z + 8, "red:1.75").box(x + 1, y1 + 4, z + 1, x + 6, y1 + 4, z + 6, "red:2.5");
}
