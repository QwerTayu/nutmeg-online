// 地面。1 文字 = 1 マス（23 ボクセル）の配置図から作る。色の決まり（paint）は、町全体の world.js でも使う。
import { Grid, hash } from "./grid.js";
import { brick } from "./pieces.js";

const T = 23;

const q = n => Math.round(n * 4) / 4, mod = (a, n) => ((a % n) + n) % n;
// 種類ごとの高さ。歩けるところの段差は 1 マスまで
const HIGH = { g: 1, h: 1, r: 0, s: 0, p: 0, f: 0, k: 0, w: -7 };

export const paint = {
  g(x, z) { const a = hash(x >> 3, z >> 3, 1), b = hash(x >> 1, z >> 2, 2); return `grass:${q(1.75 + (a > 0.7 ? 0.25 : a < 0.25 ? -0.25 : 0) + (b > 0.93 ? 0.5 : b < 0.05 ? -0.5 : 0))}`; },
  r(x, z) { const a = hash(x >> 3, z >> 2, 3), b = hash(x >> 2, z >> 1, 4); return `soil:${q(1.5 + (a > 0.6 ? 0.25 : a < 0.2 ? -0.25 : 0) + (b > 0.94 ? 0.75 : 0))}`; },
  h(x, z) { const a = hash(x >> 2, z >> 2, 5); return `soil:${a > 0.8 ? 0.5 : a > 0.55 ? 1.25 : 1}`; },
  s(x, z) { return `rope:${q(1.75 + (mod(z + Math.round(Math.sin(x / 9) * 2), 9) < 2 ? 0.25 : 0) + (hash(x >> 1, z >> 1, 6) > 0.96 ? 0.75 : 0))}`; },
  p(x, z) {
    // 奥行きの違う列に、幅の違う敷石を並べる
    let t = mod(z, 28), row = Math.floor(z / 28) * 3; for (const d of [10, 8, 10]) { if (t < d) break; t -= d; row++; }
    const w = 12 + Math.floor(hash(row, 1) * 3) * 2, u = x + Math.floor(hash(row, 2) * 12), n = Math.floor(u / w), e = mod(u, w);
    if (t === 0 || e === 0) return null;
    const v = hash(n, row, 7), worn = hash(n, row, 8) > 0.82 && e + t < 7;
    return `cream:${q(1.45 + v * 0.55 - (worn ? 0.4 : 0) + (t === 1 && v > 0.4 ? 0.2 : 0))}`;
  },
  k(x, z) { const n = Math.floor((x + (mod(Math.floor(z / 8), 2) * 11)) / 22); return mod(x + mod(Math.floor(z / 8), 2) * 11, 22) === 0 || mod(z, 8) === 0 ? null : `slate:${q(2 + hash(n, Math.floor(z / 8), 9) * 0.6)}`; },
  f(x, z) { const row = Math.floor(z / 5), n = Math.floor((x + row * 17) / 44), e = mod(x + row * 17, 44); return mod(z, 5) === 0 || e === 0 ? null : e === 2 && (mod(z, 5) === 1 || mod(z, 5) === 4) ? "timber:1" : `timber:${q(1.75 + hash(n, row, 10) * 0.6)}`; },
  w(x, z) { const l = hash(Math.floor((x + (z >> 1) * 7) / 14), z >> 1, 12); return `water:${l > 0.965 ? 2 : l > 0.88 ? 1.35 : 1}`; },
};
const GAP = { p: "stone:1", k: "slate:0.75", f: "timber:0.25" };

export function ground(rows, { tufts = 1} = {}) {
  const W = rows[0].length * T, D = rows.length * T, g = new Grid(0, -10, 0, W - 1, 6, D - 1);
  const type = (x, z) => rows[Math.min(rows.length - 1, Math.max(0, Math.floor(z / T)))][Math.min(rows[0].length - 1, Math.max(0, Math.floor(x / T)))];
  // 草と土の境だけ、4 マスの塊で入り組ませる。石と水の縁はまっすぐ
  const soft = "grsh";
  const kind = (x, z) => {
    const a = type(x, z);
    if (!soft.includes(a)) return a;
    const b = type(x + Math.round((hash(x >> 2, z >> 2, 13) - 0.5) * 11), z + Math.round((hash(x >> 2, z >> 2, 14) - 0.5) * 11));
    return soft.includes(b) ? b : a;
  };
  const map = new Array(W * D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) map[z * W + x] = kind(x, z);
  const at = (x, z) => map[Math.min(D - 1, Math.max(0, z)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const k = at(x, z), y = HIGH[k] - 1;
    let c = paint[k](x, z);
    const near = r => [at(x + r, z), at(x - r, z), at(x, z + r), at(x, z - r)];
    if (k !== "w" && near(1).includes("w")) { // 岸壁
      for (let b = -10; b < y; b++) g.set(x, b, z, brick("slate", x + z, b + 60, { w: 14, h: 5, base: 1.25 }) ?? "slate:0.25");
    } else g.box(x, k === "w" ? -10 : -3, z, x, y - 1, z, k === "g" ? "soil:0.75" : GAP[k] ?? "soil:1");
    if (k === "k" && near(4).includes("w")) { c = mod(at(x, z + 4) === "w" || at(x, z - 4) === "w" ? x : z, 20) === 0 ? "slate:1" : "slate:2.75"; g.set(x, y + 1, z, c); }
    if (k === "p" && near(3).some(n => n === "g" || n === "r")) { const u = "gr".includes(at(x, z + 3)) || "gr".includes(at(x, z - 3)) ? x : z; c = mod(u, 14) === 0 ? null : `stone:${2 + (hash(Math.floor(u / 14), 3) > 0.5 ? 0.35 : 0)}`; }
    if (c) g.set(x, y, z, c); else g.del(x, y, z).set(x, y - 1, z, GAP[k]);
    if (k === "g") {
      const h = hash(x >> 1, z, 15);
      if (near(2).some(n => n !== "g") && hash(x >> 1, z >> 1, 16) > 0.45) g.set(x, y + 1, z, "grass:2.25");
      if (tufts && hash(x >> 4, z >> 4, 17) > 0.45 && h > 0.93) g.box(x, 1, z, x, 1 + Math.floor(hash(x, z, 18) * 3), z, `grass:${2 + (x & 1) * 0.4}`);
    }
    if (k === "r" && hash(x >> 2, z >> 1, 19) > 0.985) g.set(x, y + 1, z, "stone:2.25");
  }
  return g;
}

// 広場の羅針盤。敷石の色だけで、海の共和国の印を出す
export function compass(cx, cz, R = 34) {
  return (x, z) => {
    const dx = x + 0.5 - cx, dz = z + 0.5 - cz, r = Math.hypot(dx, dz);
    if (r > R + 5) return undefined;
    if (r > R) return Math.abs(Math.atan2(dz, dx) * 12 % 2) < 0.22 ? "slate:1" : "slate:2.25";
    if (r > R - 2) return "gold:1";
    const ax = Math.abs(dx), az = Math.abs(dz), main = Math.min(ax, az) < (R - 4 - Math.max(ax, az)) * 0.2, d1 = Math.abs(dx + dz) / 1.414, d2 = Math.abs(dx - dz) / 1.414, diag = Math.min(d1, d2) < (R * 0.62 - Math.max(d1, d2)) * 0.26;
    if (main) return (ax < az ? dx * dz : -dx * dz) > 0 ? (dz < 0 && ax < az ? "red:1.25" : "slate:0.75") : dz < 0 && ax < az ? "red:2.25" : "slate:1.75";
    if (diag) return "sea:2";
    return Math.floor(r / 9) % 2 ? "cream:1.5" : "cream:1.75";
  };
}
