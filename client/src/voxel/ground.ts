import { WORLD_SCALE } from "@nutmeg/shared";
import { Grid, hash, mod, q } from "./grid";
import { brick } from "./pieces";

// 地面。1 文字 = 1 マス（23 ボクセル）の配置図から作る。色の決まり（paint）は、町全体の地面と部屋の床でも使う。
// 見本（docs/design/voxel/src/ground.js）を写したもの。形を変えるときは、先に見本を直す。
const T = WORLD_SCALE.voxelsPerTile;

// 地面の種類。g = 草、h = 掘り返した土、r = 土の道、s = 砂、p = 敷石、f = 木の床、k = 岸壁の石、w = 水
export type GroundKind = "g" | "h" | "r" | "s" | "p" | "f" | "k" | "w";
// 種類ごとの高さ。歩けるところの段差は 1 ボクセルまで
const HIGH: Readonly<Record<GroundKind, number>> = { g: 1, h: 1, r: 0, s: 0, p: 0, f: 0, k: 0, w: -7 };

// 種類ごとの色。x と z はボクセルの場所。p・k・f は、目地で null を返す
export const paint = {
  g(x: number, z: number): string {
    const a = hash(x >> 3, z >> 3, 1), b = hash(x >> 1, z >> 2, 2);
    return `grass:${q(1.75 + (a > 0.7 ? 0.25 : a < 0.25 ? -0.25 : 0) + (b > 0.93 ? 0.5 : b < 0.05 ? -0.5 : 0))}`;
  },
  r(x: number, z: number): string {
    const a = hash(x >> 3, z >> 2, 3), b = hash(x >> 2, z >> 1, 4);
    return `soil:${q(1.5 + (a > 0.6 ? 0.25 : a < 0.2 ? -0.25 : 0) + (b > 0.94 ? 0.75 : 0))}`;
  },
  h(x: number, z: number): string {
    const a = hash(x >> 2, z >> 2, 5);
    return `soil:${a > 0.8 ? 0.5 : a > 0.55 ? 1.25 : 1}`;
  },
  s(x: number, z: number): string {
    return `rope:${q(1.75 + (mod(z + Math.round(Math.sin(x / 9) * 2), 9) < 2 ? 0.25 : 0) + (hash(x >> 1, z >> 1, 6) > 0.96 ? 0.75 : 0))}`;
  },
  p(x: number, z: number): string | null {
    // 奥行きの違う列に、幅の違う敷石を並べる
    let t = mod(z, 28), row = Math.floor(z / 28) * 3;
    for (const d of [10, 8, 10]) {
      if (t < d) break;
      t -= d;
      row++;
    }
    const w = 12 + Math.floor(hash(row, 1) * 3) * 2, u = x + Math.floor(hash(row, 2) * 12), n = Math.floor(u / w), e = mod(u, w);
    if (t === 0 || e === 0) return null;
    const v = hash(n, row, 7), worn = hash(n, row, 8) > 0.82 && e + t < 7;
    return `cream:${q(1.45 + v * 0.55 - (worn ? 0.4 : 0) + (t === 1 && v > 0.4 ? 0.2 : 0))}`;
  },
  k(x: number, z: number): string | null {
    const row = Math.floor(z / 8), u = x + mod(row, 2) * 11;
    return mod(u, 22) === 0 || mod(z, 8) === 0 ? null : `slate:${q(2 + hash(Math.floor(u / 22), row, 9) * 0.6)}`;
  },
  f(x: number, z: number): string | null {
    const row = Math.floor(z / 5), n = Math.floor((x + row * 17) / 44), e = mod(x + row * 17, 44), v = mod(z, 5);
    return v === 0 || e === 0 ? null : e === 2 && (v === 1 || v === 4) ? "timber:1" : `timber:${q(1.75 + hash(n, row, 10) * 0.6)}`;
  },
  w(x: number, z: number): string {
    const l = hash(Math.floor((x + (z >> 1) * 7) / 14), z >> 1, 12);
    return `water:${l > 0.965 ? 2 : l > 0.88 ? 1.35 : 1}`;
  },
} as const satisfies Record<GroundKind, (x: number, z: number) => string | null>;
// 目地の色。
const GAP: Partial<Record<GroundKind, string>> = { p: "stone:1", k: "slate:0.75", f: "timber:0.25" };

// 配置図（1 行 = 横 1 列のマス。文字は GroundKind）から地面を作る。原点は左奥の角。tufts を 0 にすると、草の株を立てない。
export function ground(rows: readonly string[], { tufts = 1 }: { tufts?: number } = {}): Grid {
  const cols = rows[0]!.length, W = cols * T, D = rows.length * T, g = new Grid(0, -10, 0, W - 1, 6, D - 1);
  const type = (x: number, z: number) =>
    rows[Math.min(rows.length - 1, Math.max(0, Math.floor(z / T)))]![Math.min(cols - 1, Math.max(0, Math.floor(x / T)))] as GroundKind;
  // 草と土の境だけ、4 マスの塊で入り組ませる。石と水の縁はまっすぐ
  const soft = "grsh";
  const map: GroundKind[] = [];
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const a = type(x, z);
    if (!soft.includes(a)) { map.push(a); continue; }
    const b = type(x + Math.round((hash(x >> 2, z >> 2, 13) - 0.5) * 11), z + Math.round((hash(x >> 2, z >> 2, 14) - 0.5) * 11));
    map.push(soft.includes(b) ? b : a);
  }
  const at = (x: number, z: number) => map[Math.min(D - 1, Math.max(0, z)) * W + Math.min(W - 1, Math.max(0, x))]!;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const k = at(x, z), y = HIGH[k] - 1;
    let c = paint[k](x, z);
    const near = (r: number) => [at(x + r, z), at(x - r, z), at(x, z + r), at(x, z - r)];
    if (k !== "w" && near(1).includes("w")) { // 岸壁
      for (let b = -10; b < y; b++) g.set(x, b, z, brick("slate", x + z, b + 60, { w: 14, h: 5, base: 1.25 }) ?? "slate:0.25");
    } else g.box(x, k === "w" ? -10 : -3, z, x, y - 1, z, k === "g" ? "soil:0.75" : GAP[k] ?? "soil:1");
    // 岸壁の縁石
    if (k === "k" && near(4).includes("w")) {
      c = mod(at(x, z + 4) === "w" || at(x, z - 4) === "w" ? x : z, 20) === 0 ? "slate:1" : "slate:2.75";
      g.set(x, y + 1, z, c);
    }
    // 敷石が草か土に接する縁
    if (k === "p" && near(3).some(n => n === "g" || n === "r")) {
      const u = "gr".includes(at(x, z + 3)) || "gr".includes(at(x, z - 3)) ? x : z;
      c = mod(u, 14) === 0 ? null : `stone:${2 + (hash(Math.floor(u / 14), 3) > 0.5 ? 0.35 : 0)}`;
    }
    // 目地は 1 ボクセル下げる
    if (c) g.set(x, y, z, c);
    else g.del(x, y, z).set(x, y - 1, z, GAP[k]);
    if (k === "g") {
      const h = hash(x >> 1, z, 15);
      if (near(2).some(n => n !== "g") && hash(x >> 1, z >> 1, 16) > 0.45) g.set(x, y + 1, z, "grass:2.25");
      if (tufts && hash(x >> 4, z >> 4, 17) > 0.45 && h > 0.93) g.box(x, 1, z, x, 1 + Math.floor(hash(x, z, 18) * 3), z, `grass:${2 + (x & 1) * 0.4}`);
    }
    if (k === "r" && hash(x >> 2, z >> 1, 19) > 0.985) g.set(x, y + 1, z, "stone:2.25");
  }
  return g;
}

// 広場の羅針盤。敷石の色だけで、海の共和国の印を出す。真ん中（cx, cz）と半径 R から、その場所の色を返す関数を作る。外側は undefined
export function compass(cx: number, cz: number, R = 34): (x: number, z: number) => string | undefined {
  return (x, z) => {
    const dx = x + 0.5 - cx, dz = z + 0.5 - cz, r = Math.hypot(dx, dz);
    if (r > R + 5) return undefined;
    if (r > R) return Math.abs(Math.atan2(dz, dx) * 12 % 2) < 0.22 ? "slate:1" : "slate:2.25";
    if (r > R - 2) return "gold:1";
    const ax = Math.abs(dx), az = Math.abs(dz), main = Math.min(ax, az) < (R - 4 - Math.max(ax, az)) * 0.2;
    const d1 = Math.abs(dx + dz) / 1.414, d2 = Math.abs(dx - dz) / 1.414, diag = Math.min(d1, d2) < (R * 0.62 - Math.max(d1, d2)) * 0.26;
    // 北を指す針だけ赤くする
    const north = dz < 0 && ax < az;
    if (main) return (ax < az ? dx * dz : -dx * dz) > 0 ? (north ? "red:1.25" : "slate:0.75") : north ? "red:2.25" : "slate:1.75";
    if (diag) return "sea:2";
    return Math.floor(r / 9) % 2 ? "cream:1.5" : "cream:1.75";
  };
}
