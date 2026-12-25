// 港の小物と船。
import { Grid, hash } from "./grid.js";
import { q, mod, iron, side, awning } from "./kit.js";

const wood = (u, y, s = 0) => `timber:${mod(y, 4) === 0 ? 0.5 : q(1.4 + (hash(Math.floor((u + mod(y >> 2, 2) * 9) / 18), y >> 2, s) - 0.5) * 0.8)}`;
// 船体。z の向きに長い。half(z) は、その位置の半幅
function hull(g, L, W, H, { sheer = 0, stripe = "sea:2", deck = true } = {}) {
  for (let z = -L; z <= L; z++) {
    const t = z / L, bow = t > 0 ? 1 - t ** 2.6 : 1 - Math.abs(t) ** 5 * 0.45, top = H + Math.round(sheer * t * t);
    for (let y = 0; y <= top; y++) {
      const w = Math.max(0, W * bow * (0.5 + 0.5 * Math.min(1, (y + 2) / (H * 0.6)))), n = Math.round(w);
      if (n < 1) continue;
      for (const s of [-1, 1]) for (let k = 0; k < 2; k++) g.set(s > 0 ? n - 1 - k : -n + k, y, z, y >= top - 1 ? "timber:2.5" : y >= top - 5 && y < top - 1 ? stripe : wood(z + 200, y, s));
      if (y === 0 || (deck && y === H - 5)) for (let x = -n + 2; x < n - 2; x++) g.set(x, y, z, `deck:${mod(x, 4) === 0 ? 0.5 : 2}`);
      if (Math.abs(z) === L || n < 3) for (let x = -n; x < n; x++) g.set(x, y, z, y >= top - 1 ? "timber:2.5" : wood(x, y));
    }
  }
}
const mast = (g, x, z, y0, y1) => g.box(x - 1, y0, z - 1, x + 1, y1, z + 1, (_, y) => (mod(y, 23) < 2 ? "rope:1.5" : "timber:1.75"));
// 三角の帆。帆桁を斜めに架け、風をはらませる
function lateen(g, x, z, y0, h, len, [a, b], mark) {
  for (let i = 0; i <= len; i++) {
    const t = i / len, zz = z + Math.round((0.36 - t) * len), top = Math.round(y0 + h * (0.28 + 0.72 * t)), low = y0 + Math.round(t * 5);
    g.box(x + 1, top - 1, zz, x + 3, top + 1, zz, "timber:1.25");
    for (let y = low; y < top - 1; y++) { const belly = Math.round(Math.sin(((y - low) / (top - low)) * Math.PI) * Math.sin(t * Math.PI) * 3.4) * 3; const c = mark?.(i - len * 0.62, y - y0 - h * 0.32); g.box(x + 2 + belly, y, zz, x + 3 + belly, y, zz, c ?? (mod(Math.floor(i / 9), 2) ? a : b)); }
  }
}
// 新しい住人を運ぶ船
export function caravel() {
  const g = new Grid(-32, 0, -78, 32, 170, 84);
  hull(g, 58, 21, 24, { sheer: 9, stripe: "sea:1.75" });
  // 船尾の船室
  g.box(-16, 19, -54, 15, 40, -26, (x, y, z) => (y === 40 ? "timber:2.5" : z === -26 && Math.abs(x) < 5 && y < 36 ? "timber:0.5" : x === -16 || x === 15 || z === -54 || z === -26 ? (y > 26 && y < 35 && mod(x + z, 9) > 2 && mod(x + z, 9) < 7 ? "pane:2" : wood(x + z, y, 2)) : null));
  for (let x = -18; x < 18; x++) for (const z of [-56, -25]) { g.set(x, 48, z, "gold:1.5"); if (mod(x, 5) < 2) g.box(x, 41, z, x, 47, z, "timber:2"); } for (let z = -56; z < -24; z++) for (const x of [-18, 17]) { g.set(x, 48, z, "gold:1.5"); if (mod(z, 5) < 2) g.box(x, 41, z, x, 47, z, "timber:2"); }
  mast(g, 0, 8, 19, 150); mast(g, 0, -40, 40, 110);
  const sun = (u, v) => { const d = Math.hypot(u, v); return d < 8 ? "gold:2" : d < 14 && mod(Math.atan2(v, u) * 8 / Math.PI, 2) < 0.9 ? "red:2.5" : undefined; };
  lateen(g, 0, 8, 34, 104, 92, ["cream:2.25", "cream:2.75"], sun); lateen(g, 0, -40, 54, 52, 44, ["cream:2.25", "cream:2.75"]);
  for (let i = 0; i < 20; i++) for (let y = 0; y < 7 - (i >> 2); y++) g.set(0, 162 - y - Math.round(Math.sin(i / 3)), 8 - i, y & 2 ? "cream:3" : "red:2"); g.box(0, 150, 8, 0, 164, 8, "timber:1.25");
  for (let i = 0; i < 24; i++) g.box(-1, 32 + (i >> 1), 56 + i, 0, 33 + (i >> 1), 56 + i, "timber:1.75");
  for (let i = 0; i < 44; i++) for (const s of [-1, 1]) g.set(Math.round(s * (17 - i * 0.36)), 26 + i * 2, 8 + s, "rope:0.75");
  g.box(-3, 41, -58, 2, 49, -57, (x, y) => (y === 41 || y === 49 ? iron : "glow:1.5"));
  g.box(-13, 19, 22, -4, 27, 31, (x, y, z) => (x === -13 || x === -4 || z === 22 || z === 31 || y === 27 ? "leather:2" : "leather:1")).box(5, 19, 26, 12, 25, 33, "hide:1.25");
  return g;
}
export function boat(seed = 0) {
  const g = new Grid(-13, 0, -32, 13, 62, 32), c = [["red:2", "cream:3"], ["sea:2", "cream:3"], ["green:2", "gold:2"], ["gold:2", "cream:3"]][seed % 4];
  hull(g, 25, 9, 9, { sheer: 5, stripe: c[0], deck: false }); for (const z of [-10, 4]) g.box(-7, 6, z, 6, 7, z + 4, "timber:2.25");
  if (seed % 2) { mast(g, 0, 2, 4, 52); lateen(g, -1, 2, 14, 36, 30, c); } else { for (const s of [-1, 1]) for (let i = 0; i < 24; i++) g.set(s * 5, 9 + (i > 20 ? 1 : 0), -14 + i, "timber:2"); g.box(-4, 3, 12, 3, 8, 17, (x, y) => ((x + y) & 1 ? "rope:1" : "rope:2")); }
  return g;
}
// 縞の杭。船をつなぐ
export function pole(c = "red") {
  const g = new Grid(-4, 0, -4, 4, 62, 4);
  for (let y = 0; y < 54; y++) for (let x = -3; x < 3; x++) for (let z = -3; z < 3; z++) if (Math.abs(x + 0.5) + Math.abs(z + 0.5) < 4.5) g.set(x, y, z, mod(y + Math.floor((Math.atan2(z + 0.5, x + 0.5) / Math.PI + 1) * 6), 12) < 6 ? `${c}:2` : "cream:2.75");
  return g.box(-4, 54, -4, 3, 55, 3, "gold:1.5").box(-2, 56, -2, 1, 59, 1, "gold:2.25");
}
// 荷の山
export function cargo(seed = 0) {
  const g = new Grid(-24, 0, -18, 24, 40, 18);
  const crate = (x, y, z, n, c) => g.box(x, y, z, x + n, y + n, z + n, (a, b, d) => { const e = [a - x, b - y, d - z].filter(v => v <= 1 || v >= n - 1).length; return e >= 2 ? `leather:${b === y + n ? 2.75 : 2}` : [a - x, b - y, d - z].some(v => v === 0 || v === n) ? null : `leather:${mod(b, 4) === 0 ? 0.25 : 1}`; }).box(x + 4, y + 5, z + n, x + 7, y + 8, z + n, c);
  crate(-22, 0, -14, 16, "red:2"); crate(-4, 0, -12, 13, "sea:2"); if (seed % 2 === 0) crate(-18, 17, -12, 12, "gold:2");
  for (const [x, z, h, c] of [[14, 6, 11, "cream"], [6, 9, 9, "rope"], [17, -6, 13, "cream"]]) for (let y = 0; y < h; y++) { const r = 5.5 - Math.abs(y - h * 0.35) * 0.35; for (let a = -6; a < 6; a++) for (let b = -6; b < 6; b++) if (Math.hypot(a + 0.5, b + 0.5) < r) g.set(x + a, y, z + b, y === h - 2 ? "red:1.5" : `${c}:${q(1.6 + y / h - (mod(a + b, 5) === 0 ? 0.4 : 0))}`); }
  return g;
}
export function stall(c = ["red:2", "cream:3"], seed = 0) {
  const g = new Grid(-26, 0, -18, 26, 50, 24), b = { x0: -22, x1: 21, z0: -12, z1: 8 };
  for (const x of [-22, 20]) for (const z of [-12, 7]) g.box(x, 0, z, x + 1, z > 0 ? 34 : 42, z + 1, "timber:1.5");
  for (let z = -15; z < 14; z++) g.box(-25, 42 - ((z + 15) >> 2), z, 24, 42 - ((z + 15) >> 2), z, x => c[mod(Math.floor((x + 25) / 5), 2)]);
  for (let x = -25; x < 25; x++) g.box(x, 32 - (mod(x, 5) === 0 ? 0 : 1), 14, x, 34, 14, c[mod(Math.floor((x + 25) / 5), 2)]);
  g.box(-22, 0, -2, 21, 13, 10, (x, y) => (y > 11 ? "timber:2.25" : mod(x, 6) === 0 ? "timber:0.5" : "timber:1.5"));
  for (let k = 0; k < 6; k++) { const col = ["red:3", "gold:2", "green:3", "sea:3", "hide:2", "violet:1"][(k + seed) % 6]; g.box(-21 + k * 7, 14, 0, -16 + k * 7, 15, 8, (x, y, z) => (x === -21 + k * 7 || x === -16 + k * 7 || z === 0 || z === 8 ? "rope:1.5" : "leather:1")); for (let m = 0; m < 12; m++) g.box(-20 + k * 7 + (m % 2) * 2, 16 + (hash(m, k) > 0.6 ? 1 : 0), 1 + (m >> 1), -19 + k * 7 + (m % 2) * 2, 16 + (hash(m, k) > 0.6 ? 1 : 0), 1 + (m >> 1), col); }
  return g;
}
export const gull = up => { const g = new Grid(-9, 0, -4, 9, 7, 5); g.box(-1, 2, -3, 1, 4, 3, "lime:3").box(0, 3, 4, 0, 3, 5, "gold:2"); for (const s of [-1, 1]) for (let i = 2; i < 9; i++) g.box(s * i, 3 + Math.round((up ? 1 : -0.4) * (i < 5 ? i - 1 : 4) * 0.8), -1, s * i, 3 + Math.round((up ? 1 : -0.4) * (i < 5 ? i - 1 : 4) * 0.8), 1, i > 6 ? "slate:1.5" : "lime:2.75"); return g; };
export function cloud(seed) {
  const g = new Grid(0, 0, 0, 39, 9, 19);
  for (let x = 0; x < 40; x++) for (let z = 0; z < 20; z++) for (let y = 0; y < 10; y++) { let v = 0; for (let k = 0; k < 6; k++) { const cx = 7 + hash(k, seed) * 26, cz = 6 + hash(k, seed, 1) * 8, r = 4 + hash(k, seed, 2) * 5; v = Math.max(v, 1 - Math.hypot((x - cx) / r / 1.3, (z - cz) / r, y / r / 0.9)); } if (v > 0) g.set(x, y, z, "lime:3"); }
  return g;
}
// 建物の間に渡す三角旗。幅 n
export function bunting(n, sag = 10) {
  const g = new Grid(0, -sag - 9, 0, n, 1, 0), C = ["red:2", "cream:3", "sea:2", "gold:2", "green:2.5"];
  for (let i = 0; i <= n; i++) { const y = -Math.round(sag * 4 * (i / n) * (1 - i / n)); g.set(i, y, 0, "rope:1"); const e = mod(i, 11); if (e > 1 && e < 9) g.box(i, y - 7 + Math.abs(e - 5) * 2, 0, i, y - 1, 0, C[Math.floor(i / 11) % 5]); }
  return g;
}
export function laundry(n) {
  const g = new Grid(0, -16, 0, n, 0, 0); g.box(0, 0, 0, n, 0, 0, "rope:1");
  for (let i = 3, k = 0; i < n - 8; k++) { const w = 7 + Math.floor(hash(k, n) * 6); g.box(i, -8 - Math.floor(hash(k, n, 2) * 7), 0, i + w, -1, 0, ["lime:3", "mist:2.5", "rose:2.5", "ochre:3"][k % 4]); i += w + 3; }
  return g;
}
// 遠くの丘の家と木。1 マスを 4〜5 倍に伸ばして使う。面の数を抑え、霧の中で形だけ見せる
export function farHouse(mat, seed) {
  const w = 5 + (seed % 2), h = 9 + (seed * 3) % 6, g = new Grid(-w - 1, 0, -5, w, h + 8, 5);
  g.box(-w + 1, 0, -4, w - 2, h, 3, (x, y, z) => (y % 5 === 3 && mod(x, 3) === 1 && Math.abs(z + 0.5) > 3 ? "pane:1" : `${mat}:${y === h ? 2.5 : 2}`));
  for (let i = 0; i < 4; i++) g.box(-w + i, h + 1 + i, -5 + i, w - 1 - i, h + 1 + i, 4 - i, `red:${1.5 + (i % 2) * 0.35}`);
  return g;
}
// 遠くの、葉を落とした木。幹と、斜めに上がる 5 本の枝だけを見せる
export function farBare() {
  const g = new Grid(-5, 0, -5, 4, 24, 4); g.box(-1, 0, -1, 0, 7, 0, "leather:1");
  for (const [dx, dz, y, n] of [[1, 0, 5, 4], [-1, 0, 6, 4], [0, 1, 6, 4], [0, -1, 5, 4], [-1, 1, 7, 3]]) for (let i = 1; i <= n; i++) g.set(dx * i + (dx < 0 ? -1 : 0), y + i, dz * i + (dz < 0 ? -1 : 0), `leather:${i > 2 ? 1.75 : 1.25}`);
  return g.box(-1, 8, -1, 0, 9, 0, "leather:1.25").box(0, 10, -1, 0, 12, -1, "leather:1.75");
}
export function farTree(kind) {
  const g = new Grid(-5, 0, -5, 4, 24, 4), m = kind ? "grass" : "green";
  if (kind) { g.box(-1, 0, -1, 0, 6, 0, "leather:1"); for (const [y, r] of [[5, 3], [6, 4], [7, 4], [8, 4], [9, 3], [10, 2]]) g.box(-r, y, -r, r - 1, y, r - 1, (x, _, z) => (Math.abs(x + 0.5) + Math.abs(z + 0.5) > r * 1.6 ? null : `${m}:${q(0.9 + (y - 5) * 0.25)}`)); }
  else { g.box(-1, 0, -1, 0, 2, 0, "leather:1"); for (let y = 2; y < 21; y++) { const r = y > 18 ? 1 : 2; g.box(-r, y, -r, r - 1, y, r - 1, (x, _, z) => (r === 2 && (y < 4 || y > 14) && Math.abs(x + 0.5) + Math.abs(z + 0.5) > 2.6 ? null : `${m}:${q(1 + (y >> 2) * 0.25)}`)); } }
  return g;
}
// 水際の岩。4 マスの塊で積み、上の面だけ明るくする
export function crag(seed = 0) {
  const g = new Grid(-20, 0, -16, 19, 24, 15), n = 4;
  for (let x = -20; x < 20; x++) for (let z = -16; z < 16; z++) {
    const a = Math.floor(x / n), b = Math.floor(z / n); let h = 0;
    for (const [cx, cz, r, t] of [[-1.5, -0.5, 3.6, 20], [2, 1, 2.8, 13], [-3, 2, 2, 8]]) h = Math.max(h, t * (1 - (Math.hypot(a + 0.5 - cx, b + 0.5 - cz) / r) ** 2));
    const top = Math.floor((h + hash(a, b, seed) * 4) / 4) * 4 - 1; if (h <= 0 || top < 1) continue;
    for (let y = 0; y <= top; y++) g.set(x, y, z, y === top ? (hash(a, b, seed + 1) > 0.75 ? "grass:1.5" : "stone:2.25") : `stone:${q(1 + (hash(a + b, y >> 2, seed) - 0.5) * 0.6 + (y / 24) * 0.6)}`);
  }
  return g;
}
