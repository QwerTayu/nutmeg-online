// これから建つ建物の中の、大きな家具と仕掛け。原点は足元の真ん中、正面は手前（+z）。
import { Grid, hash } from "./grid.js";
import { q, mod, iron, planks, dome, lime } from "./kit.js";

export const disc = (g, cx, cz, r, y0, y1, c) => g.box(Math.floor(cx - r), y0, Math.floor(cz - r), Math.ceil(cx + r), y1, Math.ceil(cz + r), (x, y, z) => (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) < r ? (typeof c === "function" ? c(x, y, z) : c) : null));
export const ball = (g, cx, cy, cz, r, c) => { for (let y = -Math.ceil(r); y <= r; y++) { const s = Math.sqrt(Math.max(0, r * r - (y + 0.5) ** 2)); if (s > 0.4) disc(g, cx, cz, s, cy + y, cy + y, c); } return g; };
const plank = (x, z, base = 2, s = 0) => `timber:${mod(z, 5) === 0 ? base - 0.75 : q(base + (hash(Math.floor(z / 5), x >> 4, s) - 0.5) * 0.5)}`;
// 太さのある線。車輪の輻や腕に使う
export const line = (g, [x0, y0, z0], [x1, y1, z1], w, c) => { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0))); for (let i = 0; i <= n; i++) { const p = (a, b) => Math.round(a + ((b - a) * i) / n); g.box(p(x0, x1), p(y0, y1), p(z0, z1), p(x0, x1) + w - 1, p(y0, y1) + w - 1, p(z0, z1) + w - 1, typeof c === "function" ? c(i / n) : c); } return g; };

export function column(h = 86, mat = "lime") {
  const g = new Grid(-9, 0, -9, 8, h, 8);
  g.box(-8, 0, -8, 7, 3, 7, (_, y) => `${mat}:${y === 3 ? 2.75 : 1.5}`); disc(g, 0, 0, 7, 4, 6, `${mat}:2.25`);
  for (let y = 7; y < h - 8; y++) for (let x = -6; x < 6; x++) for (let z = -6; z < 6; z++) if (Math.hypot(x + 0.5, z + 0.5) < 5.4) g.set(x, y, z, `${mat}:${mod(Math.floor(Math.atan2(z + 0.5, x + 0.5) * 5), 3) === 0 ? 1.5 : 2.4}`);
  disc(g, 0, 0, 7, h - 8, h - 6, "gold:1.75"); return g.box(-8, h - 5, -8, 7, h, 7, (_, y) => `${mat}:${y > h - 2 ? 2.75 : 1.75}`);
}
export function bench(w = 20, c = "red") {
  const g = new Grid(-w, 0, -6, w, 22, 6);
  for (const x of [-w + 2, w - 4]) g.box(x, 0, -4, x + 1, 7, 4, "timber:1"); g.box(-w, 8, -5, w - 1, 9, 4, (x, y, z) => (y === 9 && z > -4 && Math.abs(x + 0.5) < w - 2 ? `${c}:1.75` : "timber:1.75"));
  return g.box(-w, 10, -6, w - 1, 20, -5, (x, y) => (y > 18 ? "timber:2.25" : y < 13 || mod(x, 6) < 2 ? "timber:1.25" : null));
}
export function longTable(w = 30, d = 13, { cloth, lamps = 2, seed = 0 } = {}) {
  const g = new Grid(-w - 1, 0, -d - 1, w + 1, 34, d + 1);
  for (const x of [-w + 3, w - 6]) for (const z of [-d + 2, d - 5]) g.box(x, 0, z, x + 2, 13, z + 2, "timber:1");
  g.box(-w, 14, -d, w - 1, 16, d - 1, (x, y, z) => (y === 16 ? (cloth && Math.abs(z + 0.5) < d * 0.6 ? `${cloth}:${Math.abs(z + 0.5) > d * 0.6 - 2 ? 1 : 1.75}` : plank(x + 80, z, 2.25, seed)) : "timber:1.25"));
  for (let i = 0; i < lamps; i++) { const x = Math.round(-w + (2 * w * (i + 0.5)) / lamps); g.box(x - 2, 17, -2, x + 1, 17, 1, "gold:1.25").box(x - 1, 18, -1, x, 23, 0, "gold:2").box(x - 4, 24, -3, x + 3, 28, 2, (a, y) => (y === 28 ? "gold:1.5" : `green:${y === 24 ? 3 : 2.25}`)).box(x - 3, 23, -2, x + 2, 23, 1, "glow:2"); }
  return g;
}
function openBook(g, x, y, z) { return g.box(x, y, z, x + 12, y, z + 8, "leather:1").box(x + 1, y + 1, z + 1, x + 11, y + 1, z + 7, (a, _, b) => (a === x + 6 ? "rope:1.5" : mod(b, 2) && a !== x + 1 && a !== x + 11 && a !== x + 5 && a !== x + 7 ? "rope:1.75" : "cream:3")); }
export function lectern() {
  const g = new Grid(-10, 0, -9, 10, 34, 9); g.box(-7, 0, -5, 6, 2, 5, "timber:1").box(-2, 3, -2, 1, 20, 1, "timber:1.5");
  for (let z = -7; z < 8; z++) g.box(-9, 26 - ((z + 7) >> 1), z, 8, 27 - ((z + 7) >> 1), z, (x, y) => (z === 7 ? "gold:1.75" : `timber:${y & 1 ? 2 : 1.25}`));
  for (let z = -5; z < 5; z++) g.box(-7, 28 - ((z + 7) >> 1), z, 6, 28 - ((z + 7) >> 1), z, x => (x === -1 || x === 0 ? "rope:1.5" : mod(z, 2) && Math.abs(x + 0.5) < 5.5 ? "rope:1.75" : "cream:3")); return g;
}
export function globe(r = 9) {
  const g = new Grid(-r - 5, 0, -r - 5, r + 5, r * 2 + 26, r + 5), cy = 14 + r;
  disc(g, 0, 0, r * 0.8, 0, 1, "timber:1"); disc(g, 0, 0, 2, 2, 13, "timber:1.75");
  ball(g, 0, cy, 0, r, (x, y, z) => { const a = Math.atan2(z + 0.5, x + 0.5); return hash(Math.floor(a * 2.2 + (y >> 2)), y >> 2, 6) > 0.62 ? "rope:2" : mod(y - cy, 5) === 0 ? "sea:1.6" : "sea:2.2"; });
  for (let i = 0; i < 80; i++) { const a = (i / 80) * Math.PI * 2; g.set(Math.round(Math.cos(a) * (r + 2)), cy + Math.round(Math.sin(a) * (r + 2)), 0, "gold:2"); } return g;
}
// 梯子。棚に立て掛ける
export function ladder(h = 60) { const g = new Grid(-7, 0, 0, 7, h, 18); for (let y = 0; y < h; y++) { const z = Math.round((1 - y / h) * 14); for (const x of [-6, 4]) g.box(x, y, z, x + 1, y, z + 1, "timber:2.25"); if (mod(y, 7) === 4) g.box(-4, y, z, 3, y, z + 1, "timber:1.5"); } return g; }
// 仕分けした値を書く取引の板。文字は label を重ねる
export function boardFrame(w, h) { const g = new Grid(-w - 3, 0, -1, w + 3, h + 8, 4); g.box(-w - 2, 0, 0, w + 1, h + 3, 2, (x, y) => (Math.min(x + w + 2, w + 1 - x, y, h + 3 - y) < 3 ? (y > h ? "timber:2.5" : "timber:1.75") : "board:0.75")); for (let x = -w; x < w; x++) if (Math.abs(mod(x, 14) - 7) < 4) g.box(x, h + 4, 1, x, h + 7 - Math.abs(mod(x, 14) - 7), 2, "gold:2"); return g; }
export function sacks(seed = 0) {
  const g = new Grid(-16, 0, -12, 16, 22, 12), C = ["rope", "cream", "hide"];
  [[-8, -2, 13], [5, -4, 15], [-1, 6, 10], [11, 5, 8]].forEach(([cx, cz, h], i) => { for (let y = 0; y < h; y++) { const r = 6 - Math.abs(y - h * 0.35) * 0.4; disc(g, cx, cz, y > h - 3 ? r * 0.6 : r, y, y, (x, b, z) => (y === h - 3 ? "red:1.5" : y > h - 3 ? ["gold:2", "green:2.5", "red:3", "sea:3"][(i + seed) % 4] : `${C[(i + seed) % 3]}:${q(1.5 + y / h - (mod(x + z, 5) === 0 ? 0.4 : 0))}`)); } }); return g;
}
// 軸 A から B へ伸びる筒。軸からの距離で塗るので、斜めでも輪切りの縞が出ない。r(t) は太さ、c(t, x) は色（t は 0〜1）
function tube(g, A, B, r, c) {
  const d = B.map((v, i) => v - A[i]), len = Math.hypot(...d), n = d.map(v => v / len), R = 12, lo = A.map((v, i) => Math.floor(Math.min(v, B[i])) - R), hi = A.map((v, i) => Math.ceil(Math.max(v, B[i])) + R);
  for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) {
    const p = [x + 0.5 - A[0], y + 0.5 - A[1], z + 0.5 - A[2]], t = p[0] * n[0] + p[1] * n[1] + p[2] * n[2]; if (t < 0 || t > len) continue;
    const off = Math.hypot(p[0] - t * n[0], p[1] - t * n[1], p[2] - t * n[2]); if (off < r(t / len)) g.set(x, y, z, c(t / len, off, x));
  }
  return g;
}
// 望遠鏡。石の台と青銅の架台に載せ、真鍮の筒を空へ向ける。手前の細い側がのぞき口
export function telescope() {
  const g = new Grid(-30, 0, -46, 30, 104, 44), ringed = t => [0.02, 0.2, 0.47, 0.74, 0.97].some(k => Math.abs(t - k) < 0.022);
  disc(g, 0, 0, 24, 0, 3, (x, y, z) => (y === 3 ? (Math.hypot(x + 0.5, z + 0.5) > 21 ? "lime:2.75" : "lime:2.25") : "lime:1.5")); disc(g, 0, 0, 17, 4, 6, (_, y) => (y === 6 ? "bronze:2.25" : "bronze:1.5"));
  // 方位の歯車と、横の小さな輪
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; g.box(Math.round(Math.sin(a) * 18) - 1, 4, Math.round(Math.cos(a) * 18) - 1, Math.round(Math.sin(a) * 18), 5, Math.round(Math.cos(a) * 18), "gold:1.5"); }
  for (let y = 7; y < 36; y++) disc(g, 0, 0, 9 - Math.min(4, (y - 7) * 0.3) + (y > 31 ? (y - 31) * 0.8 : 0), y, y, x => `bronze:${y > 33 ? 2.25 : x < -2 ? 1.75 : x < 3 ? 1.5 : 1}`);
  for (const x of [-15, 11]) g.box(x, 36, -4, x + 3, 60, 3, (a, y, z) => (y > 57 ? "gold:2" : z === 3 ? "bronze:2" : "bronze:1.25")).box(x - 1, 51, -3, x + 4, 57, 2, "gold:1.75"); g.box(-15, 34, -5, 14, 37, 4, (_, y) => (y === 37 ? "bronze:2.25" : "bronze:1.5"));
  tube(g, [0, 28, 34], [0, 92, -36], t => (t < 0.06 ? 4.6 : t < 0.2 ? 3.4 : t < 0.47 ? 6.4 : 9.2) + (ringed(t) ? 1.4 : 0), (t, off, x) => (t > 0.975 && off < 8 ? "sea:2.75" : ringed(t) ? "gold:2.5" : t < 0.2 ? "leather:1" : t < 0.47 ? (x < -2 ? "leather:1.75" : "leather:1.25") : x < -3 ? "gold:2" : x < 4 ? "gold:1.75" : "gold:1.25"));
  tube(g, [0, 58, 18], [0, 86, -12], () => 2.2, (t, off, x) => (t > 0.92 ? "sea:3" : x < 0 ? "bronze:2.25" : "bronze:1.5")); // 沿えの小さな筒
  tube(g, [15, 54, 0], [23, 54, 0], () => 1.6, () => "bronze:2"); for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; g.box(22, 54 + Math.round(Math.sin(a) * 8), Math.round(Math.cos(a) * 8), 23, 54 + Math.round(Math.sin(a) * 8), Math.round(Math.cos(a) * 8), "gold:2.25"); }
  return g.box(22, 47, 0, 22, 61, 0, "gold:1.75").box(22, 54, -7, 22, 54, 7, "gold:1.75");
}
// 天球儀。輪は別々に回す（next.js の tick）
export function orreryBase() { const g = new Grid(-14, 0, -14, 14, 62, 14); disc(g, 0, 0, 13, 0, 2, "timber:1.25"); disc(g, 0, 0, 9, 3, 4, "gold:1.5"); disc(g, 0, 0, 2.5, 5, 40, "gold:1.75"); ball(g, 0, 46, 0, 6, (x, y) => `glow:${y > 46 ? 2 : 1.25}`); return g; }
export function orreryArm(len, r, c, moon) { const g = new Grid(-3, -r - 2, -r - 4, len + r + 6, r + 4, r + 4); g.box(0, 0, 0, len, 0, 0, "gold:2"); ball(g, len, 0, 0, r, (x, y, z) => `${c}:${q(1.75 + (hash(x >> 1, y >> 1, z >> 1) > 0.6 ? 0.75 : 0))}`); if (moon) g.box(len + r + 2, 1, 0, len + r + 3, 2, 1, "cream:3"); return g; }
// 灯台の硝子。輪切りの段を重ねた、大きな集光の玉
export function lens() {
  const g = new Grid(-24, 0, -24, 24, 84, 24); disc(g, 0, 0, 22, 0, 4, (_, y) => (y === 4 ? "slate:2.5" : "slate:1.25")); disc(g, 0, 0, 13, 5, 18, (x, y, z) => (mod(Math.floor(Math.atan2(z, x) * 5), 2) ? "bronze:1.25" : "bronze:2")); disc(g, 0, 0, 18, 19, 21, "gold:1.75");
  for (let y = 22; y < 66; y++) { const t = Math.abs(y - 43.5) / 22, r = 9 + 8 * Math.sqrt(Math.max(0, 1 - t * t)) - (mod(y, 4) === 0 ? 1.5 : 0); for (let x = -18; x < 18; x++) for (let z = -18; z < 18; z++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < r && d > r - 2.6) { const rib = mod(Math.atan2(z + 0.5, x + 0.5) * 4 / Math.PI, 1) < 0.12; g.set(x, y, z, rib ? "gold:2" : mod(y, 4) === 0 ? "sea:2.75" : Math.abs(y - 43.5) < 7 ? "glow:2.25" : "water:2.6"); } } }
  disc(g, 0, 0, 14, 66, 68, "gold:1.75"); dome(g, 0, 0, 13, 69, 9, "bronze"); return g.box(-1, 78, -1, 0, 82, 0, "gold:2.25");
}
// 評議の席。中心を囲む段々の半円
export function tiers(R, n) {
  const g = new Grid(-R - 2, 0, -R - 2, R + 2, n * 7 + 14, 14);
  for (let x = -R - 1; x <= R; x++) for (let z = -R - 1; z < 12; z++) { const d = Math.hypot(x + 0.5, z + 0.5), k = Math.floor((d - (R - n * 18)) / 18); if (k < 0 || d >= R || (z > 0 && Math.abs(x) < R - n * 18)) continue; const a = Math.atan2(x + 0.5, -z - 0.5), f = d - (R - n * 18) - k * 18, top = (k + 1) * 7 - 1; if (Math.min(Math.abs(a), Math.abs(Math.abs(a) - 1.02)) * d < 5) { const s = Math.min(top, k * 7 + Math.floor(f / 6) * 2 + 1); g.box(x, 0, z, x, s, z, `lime:${mod(Math.floor(f), 6) === 0 ? 2.75 : 1.9}`); continue; } g.box(x, 0, z, x, top, z, (_, y) => (y === top ? "timber:2" : lime(Math.floor(a * d) + 300, y, k, 1.9))); if (f > 7 && f < 15) g.box(x, top + 1, z, x, top + 7, z, (_, y) => (y === top + 7 ? "red:2" : "timber:1.25")); if (f > 14) g.box(x, top + 8, z, x, top + 13, z, mod(Math.floor(a * d), 7) === 0 ? "timber:0.75" : "timber:1.6"); }
  return g;
}
// 町の模型。総督府の卓に載せる
export function townModel() {
  const g = new Grid(-40, 0, -26, 40, 44, 26); for (const x of [-35, 31]) for (const z of [-21, 18]) g.box(x, 0, z, x + 3, 12, z + 3, "timber:1"); g.box(-38, 13, -24, 37, 16, 23, (x, y) => (y === 16 ? "timber:2.5" : "timber:1.25"));
  const sea = (x, z) => z > 4 + Math.sin(x / 7) * 4 && x < 16; g.box(-35, 17, -21, 34, 17, 20, (x, _, z) => (sea(x, z) ? (hash(x >> 2, z >> 1) > 0.85 ? "sea:3" : "sea:2") : z < -8 ? "grass:2" : mod(x, 13) === 0 || mod(z, 9) === 0 ? "stone:2.5" : "grass:1.75")).box(-35, 18, -21, 34, 20, -9, (x, y) => (y === 20 ? "grass:2.25" : "lime:1.5"));
  for (let i = 0; i < 26; i++) { const x = -32 + Math.floor(hash(i, 1) * 60), z = -19 + Math.floor(hash(i, 2) * 34); if (sea(x + 2, z + 4) || sea(x, z)) continue; const y = z < -8 ? 21 : 18, h = 3 + Math.floor(hash(i, 3) * 4); g.box(x, y, z, x + 4, y + h, z + 3, ["rose:2", "ochre:2.25", "lime:2.5", "mist:2"][i % 4]).box(x - 1, y + h + 1, z - 1, x + 5, y + h + 1, z + 4, "red:2").box(x + 1, y + h + 2, z, x + 3, y + h + 2, z + 3, "red:2.5"); }
  g.box(-4, 18, -4, 0, 34, 0, "lime:2.5").box(-5, 35, -5, 1, 36, 1, "red:2").box(-3, 37, -3, -1, 39, -1, "gold:2").box(26, 18, 10, 29, 33, 13, (_, y) => (mod(y >> 2, 2) ? "red:2" : "lime:3")).box(27, 34, 11, 28, 36, 12, "glow:2"); g.box(-20, 18, 12, -12, 19, 14, "timber:1.5").box(-16, 20, 13, -16, 27, 13, "timber:2").box(-15, 21, 13, -11, 26, 13, "cream:3"); return g;
}
// 壁ぎわの売り台。kind は通貨で買える物（PLAN.md）: "frame" アイコンの枠、"paper" 壁紙、"stamp" ステッカー、"tale" 小ネタ。
// 日よけは壁側の半分だけに掛け、見下ろしても奥の掛け板まで見えるようにする
export function vendor(kind, [a, b] = ["red:2", "cream:3"]) {
  const g = new Grid(-28, 0, -20, 28, 64, 26), stripe = x => (mod(Math.floor((x + 30) / 5), 2) ? b : a);
  for (const x of [-24, 22]) { g.box(x, 0, -15, x + 1, 56, -14, (_, y) => (y < 2 ? "timber:0.75" : "timber:1.5")); for (let k = 0; k < 11; k++) g.box(x, 44 + k, -13 + k, x + 1, 45 + k, -13 + k, "timber:1.25"); }
  for (let z = -18; z < 3; z++) { const y = 58 - ((z + 18) >> 2); g.box(-27, y, z, 26, y, z, stripe); } for (let x = -27; x < 27; x++) g.box(x, 50 - (mod(x + 30, 5) === 2 ? 1 : 0), 3, x, 53, 3, stripe(x));
  g.box(-24, 0, 0, 23, 15, 14, (x, y, z) => (y < 2 ? "timber:0.5" : y > 13 ? "timber:1.25" : z === 14 && mod(x, 12) < 2 ? "timber:1" : "timber:1.75")).box(-26, 16, -2, 25, 17, 16, (x, y, z) => (y === 17 ? plank(x + 60, z, 2.5) : "timber:1.25"));
  g.box(-23, 17, -14, 22, 40, -13, (x, y) => (y > 38 || y < 19 ? "timber:2" : planks(x + 40, y))); // 奥の掛け板
  if (kind === "frame") {
    const F = ["gold:2.25", "red:2", "sea:2", "bronze:2", "plum:2", "steel:2"];
    F.forEach((c, i) => { const cx = -16 + (i % 3) * 16, cy = 34 - Math.floor(i / 3) * 10, round = i % 2; for (let x = -5; x < 5; x++) for (let y = -4; y < 5; y++) { const e = round ? Math.hypot(x + 0.5, y) : Math.max(Math.abs(x + 0.5), Math.abs(y) + 0.5); if (e < 5) g.box(cx + x, cy + y, -12, cx + x, cy + y, e > 3.2 ? -10 : -12, e > 3.2 ? c : "cream:2.75"); } if (i % 3 === 0) g.box(cx - 1, cy + 4, -10, cx, cy + 5, -9, "gold:2.75"); });
    for (const [x, c] of [[-18, "red:2"], [-2, "gold:2.25"], [13, "sea:2"]]) for (let y = 0; y < 11; y++) g.box(x - 5, 18 + y, 10 - (y >> 1), x + 5, 18 + y, 11 - (y >> 1), (u, _, z) => (z === 10 - (y >> 1) ? "timber:1" : y < 2 || y > 8 || Math.abs(u - x) > 3 ? c : "cream:3"));
  }
  if (kind === "paper") {
    const P = [["rose:2", (x, y) => mod(x, 4) < 2 && "rose:1.25"], ["sage:2", (x, y) => mod(x + y, 6) < 2 && "sage:1"], ["mist:2.25", (x, y) => mod(y + (mod(x, 8) < 4 ? 0 : 2), 5) === 0 && "mist:1.25"]];
    P.forEach(([c, f], i) => { const x0 = -20 + i * 14; g.box(x0, 20, -12, x0 + 11, 37, -12, (x, y) => f(x, y) || c).box(x0 - 1, 37, -12, x0 + 12, 38, -10, "timber:2.5").box(x0 - 1, 19, -12, x0 + 12, 20, -10, "timber:2.5"); });
    g.box(-22, 18, 0, 0, 25, 12, (x, y, z) => (x === -22 || x === 0 || z === 0 || z === 12 ? (mod(y, 3) === 0 ? "rope:1" : "rope:1.75") : null)); ["red:2", "sea:2", "ochre:2.25", "sage:2", "plum:2", "rose:2"].forEach((c, i) => { const x = -18 + (i % 3) * 7, z = 3 + Math.floor(i / 3) * 6, h = 31 + ((i * 5) % 6); disc(g, x, z, 2.7, 18, h, (_, y) => (y === h ? "cream:3" : y === h - 3 ? "gold:2" : c)); });
    for (const [x, z, c] of [[6, 3, "mist:2"], [6, 9, "rose:2.25"]]) g.box(x, 18, z, x + 17, 21, z + 3, (u, y) => (u === x || u === x + 17 ? "cream:3" : Math.abs(u - x - 8) < 2 ? "gold:2" : c)); g.box(8, 22, 6, 21, 25, 9, (u) => (u === 8 || u === 21 ? "cream:3" : Math.abs(u - 14) < 2 ? "gold:2" : "sage:2"));
  }
  if (kind === "stamp") {
    const S = [[".#.#.", "#####", "#####", ".###.", "..#.."], ["..#..", ".###.", "#####", ".###.", "#...#"], [".##..", "####.#", "######", "####.#", ".##.."], ["..#..", "..#..", "#####", ".###.", ".#.#."]], C = ["red:2.25", "gold:2.25", "sea:2.25", "grass:2.25", "violet:1.5", "rose:2"];
    const sticker = (cx, cy, k, put) => S[k % 4].forEach((r, j) => [...r].forEach((ch, i) => ch === "#" && put(cx + i, cy - j, C[(k * 5 + (cx & 3)) % 6])));
    g.box(-21, 20, -12, 20, 37, -12, (x, y) => (x === -21 || x === 20 || y === 20 || y === 37 ? "timber:2.5" : "cream:2.5")); for (let i = 0; i < 10; i++) sticker(-18 + (i % 5) * 8, 35 - Math.floor(i / 5) * 8, i, (x, y, c) => g.set(x, y, -11, c));
    for (let n = 0; n < 3; n++) for (let v = 0; v < 12; v++) { const x0 = -23 + n * 16, y = 18 + (v >> 1), z = 13 - v; g.box(x0, y, z, x0 + 13, y, z, u => (u === x0 || u === x0 + 13 || v === 0 || v === 11 ? "cream:2.25" : "cream:3")).box(x0, 18, z, x0 + 13, y - 1, z, "timber:1.25"); } for (let n = 0; n < 3; n++) for (let i = 0; i < 2; i++) sticker(-21 + n * 16 + i * 6, 11, n * 2 + i, (x, y, c) => { const v = y - 5; g.set(x, 19 + (v >> 1), 13 - v, c); });
  }
  if (kind === "tale") {
    // 封をした巻物を升に入れる。中身は買うまで見えない
    for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) { const x = -21 + i * 7, y = 20 + r * 6; g.box(x, y, -12, x + 6, y + 5, -9, (u, v, z) => (u === x || v === y ? "timber:2.25" : z === -12 ? "timber:0.75" : null)); if (hash(i, r, 3) > 0.25) roll(g, x + 3, y + 3, -11, -8, 1.9, ["rope:2.5", "cream:3", "rose:2.25", "mist:2.25"][(i * 3 + r) % 4]); }
    for (const [x, z, c] of [[-19, 3, "red:2"], [-9, 8, "sea:2"], [2, 3, "gold:2.25"], [12, 8, "red:2"]]) g.box(x, 18, z, x + 11, 20, z + 2, (u, y) => (u === x || u === x + 11 ? "rope:1.5" : Math.abs(u - x - 5) < 1 ? c : y === 20 ? "cream:3" : "rope:2.5")).set(x + 5, 21, z + 1, c);
    g.box(16, 18, 2, 21, 18, 6, "timber:1").box(17, 19, 3, 20, 20, 5, "red:1.5").box(18, 21, 4, 19, 25, 4, "gold:2");
  }
  return g;
}
// 正面を向いた短い巻物
const roll = (g, cx, cy, z0, z1, r, c) => { for (let x = -3; x < 3; x++) for (let y = -3; y < 3; y++) { const d = Math.hypot(x + 0.5, y + 0.5); if (d < r) g.box(cx + x, cy + y, z0, cx + x, cy + y, z1, (_, b, z) => (z === z1 && d < 1 ? "red:1.75" : c)); } };
// 巻いた帆布の山。取引所に並べる交易品の見本
export function bolts() {
  const g = new Grid(-24, 0, -14, 24, 26, 14); g.box(-22, 0, -12, 21, 2, 11, (x, y) => (mod(x, 8) === 0 ? "timber:0.75" : y === 2 ? "timber:2" : "timber:1.25"));
  [[-8, 0], [0, 0], [8, 0], [-4, 1], [4, 1], [0, 2]].forEach(([z, k], i) => { const cy = 7 + k * 7, L = 19 - (i % 3), c = ["cream", "cream", "mist", "cream", "rose", "cream"][i]; for (let y = -4; y < 4; y++) for (let w = -4; w < 4; w++) { const d = Math.hypot(y + 0.5, w + 0.5); if (d < 3.9) g.box(-L, cy + y, z + w, L, cy + y, z + w, x => (Math.abs(x) === L ? (d < 1.2 ? "timber:1" : mod(Math.floor(d * 1.5), 2) ? `${c}:1.75` : `${c}:2.75`) : Math.abs(Math.abs(x) - 12) < 1 ? "rope:1" : `${c}:${y > 1 ? 2.75 : y > -2 ? 2.5 : 1.75}`)); } });
  return g;
}
// 灯台の油の壺と、巻いた縄
export function jars() {
  const g = new Grid(-20, 0, -14, 20, 26, 14); [[-10, -4, 20, "ochre"], [1, -6, 23, "hide"], [-3, 6, 15, "ochre"]].forEach(([cx, cz, h, m]) => { for (let y = 0; y < h; y++) { const t = y / h, r = t < 0.1 ? 3.6 : t < 0.75 ? 3.6 + Math.sin(((t - 0.1) / 0.65) * Math.PI) * 2.6 : t < 0.9 ? 2.4 : 3.2; disc(g, cx, cz, r, y, y, x => (t > 0.9 ? `${m}:2.5` : t > 0.42 && t < 0.52 ? "sea:1.75" : `${m}:${x < cx - 1 ? 2 : 1.5}`)); } disc(g, cx, cz, 1.8, h, h, "leather:1"); });
  for (let y = 0; y < 7; y++) disc(g, 11, 4, 7 - (y > 4 ? 1 : 0), y, y, (x, b, z) => { const d = Math.hypot(x + 0.5 - 11, z + 0.5 - 4); return d < 2.6 ? null : `rope:${mod(b + Math.floor(d), 2) ? 1.25 : 2.25}`; }); return g;
}
// 建物の模型の台。0 鐘楼、1 丸屋根の図書館、2 円形闘技場
export function plinth(i = 0) {
  const g = new Grid(-14, 0, -14, 14, 58, 14); g.box(-11, 0, -11, 10, 2, 10, "lime:1.75").box(-9, 3, -9, 8, 19, 8, (x, y, z) => ((z === 8 || x === -9 || x === 8) && y > 5 && y < 17 && Math.abs(x + 0.5) < 6.5 ? "lime:2" : "lime:2.5")).box(-11, 20, -11, 10, 22, 10, (_, y) => (y === 22 ? "lime:2.75" : "lime:1.75")).box(-9, 23, -9, 8, 23, 8, "grass:2");
  if (i === 0) g.box(-3, 24, -3, 2, 42, 2, (x, y) => (mod(y, 6) === 0 ? "lime:1.5" : "lime:2.5")).box(-1, 33, 3, 0, 34, 3, "gold:2.5").box(-4, 43, -4, 3, 43, 3, "lime:2.75").box(-3, 44, -3, 2, 47, 2, (x, _, z) => (Math.abs(x + 0.5) > 2 && Math.abs(z + 0.5) > 2 ? "lime:2" : null)).box(-1, 45, -1, 0, 46, 0, "gold:2").box(-4, 48, -4, 3, 48, 3, "red:1.75").box(-3, 49, -3, 2, 50, 2, "red:2").box(-1, 51, -1, 0, 53, 0, "red:2.5");
  if (i === 1) { g.box(-7, 24, -5, 6, 32, 5, (x, y, z) => (z === 5 && y < 30 && mod(x + 7, 4) === 1 ? "slate:1" : "ochre:2.25")).box(-8, 33, -6, 7, 33, 6, "lime:2.5"); dome(g, 0, 0, 5.5, 34, 6, "bronze"); g.box(-1, 40, -1, 0, 43, 0, "gold:2.25"); }
  if (i === 2) for (let x = -8; x < 8; x++) for (let z = -8; z < 8; z++) { const d = Math.hypot(x + 0.5, z + 0.5), a = Math.floor(((Math.atan2(z + 0.5, x + 0.5) + Math.PI) * 14) / Math.PI); if (d < 8.2) g.box(x, 24, z, x, d > 7 ? 33 : d > 3 ? 24 + Math.floor((d - 3) * 1.6) : 24, z, (_, y) => (d < 3 ? "rope:2.5" : d > 7 ? (mod(y, 5) > 0 && mod(y, 5) < 4 && mod(a, 2) ? "lime:1" : "lime:2.5") : "lime:2.75")); }
  return g;
}
// 交易品を量る大きな天秤。取引所の真ん中に置く
export function balance() {
  const g = new Grid(-34, 0, -24, 34, 76, 24); disc(g, 0, 0, 23, 0, 2, (x, y, z) => (y === 2 ? (Math.hypot(x + 0.5, z + 0.5) > 20 ? "lime:2.75" : "red:1.75") : "lime:1.5")); disc(g, 0, 0, 16, 3, 7, (x, y) => (y === 7 ? "lime:2.75" : "lime:2")); disc(g, 0, 0, 9, 8, 10, (_, y) => (y === 10 ? "gold:2.25" : "gold:1.5"));
  for (let y = 11; y < 62; y++) disc(g, 0, 0, y < 15 ? 5 - (y - 11) * 0.5 : y > 26 && y < 30 ? 3.6 : 2.4, y, y, x => `gold:${x < 0 ? 2 : 1.5}`); ball(g, 0, 65, 0, 4, (_, y) => `gold:${y > 65 ? 2.75 : 2}`);
  for (let x = -29; x < 30; x++) { const y = 58 + Math.round(x * 0.1); g.box(x, y, -1, x, y + 2, 1, (_, b) => `gold:${b === y + 2 ? 2.5 : 1.5}`); }
  for (const s of [-1, 1]) { const cx = s * 26, top = 58 + Math.round(s * 2.6), py = top - 27; for (const [a, b] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) line(g, [cx, top - 1, 0], [cx + a, py + 2, b], 1, k => (Math.round(k * 26) & 2 ? "gold:2.25" : "gold:1.25")); disc(g, cx, 0, 11, py, py, "gold:1.25"); disc(g, cx, 0, 12, py + 1, py + 1, "gold:2"); disc(g, cx, 0, 10, py + 1, py + 1, "gold:1.25");
    if (s < 0) g.box(cx - 6, py + 2, -5, cx + 1, py + 8, 3, (x, y, z) => (mod(y - py, 3) === 1 ? "timber:1" : "timber:2")).box(cx + 3, py + 2, -2, cx + 7, py + 6, 3, "red:2").box(cx + 4, py + 7, -1, cx + 6, py + 7, 2, "red:2.75"); else for (const [x, z, h] of [[-5, -4, 6], [1, -5, 8], [-2, 2, 5], [5, 1, 4]]) disc(g, cx + x, z, 3, py + 2, py + 1 + h, (_, y) => (y === py + 1 + h ? "bronze:2.75" : mod(y, 2) ? "bronze:1.25" : "bronze:2")); }
  return g;
}
// 学舎の 2 人掛けの机。天板は手前へ少し傾き、本とインク壺を載せる。座るのは手前（+z）の側
export function schoolDesk(seed = 0) {
  const g = new Grid(-25, 0, -12, 25, 32, 12); for (const x of [-22, 19]) g.box(x, 0, -8, x + 2, 13, 7, (_, y, z) => (y < 2 || y > 11 || Math.abs(z + 0.5) < 2 ? "timber:1" : null)); g.box(-21, 5, 5, 20, 12, 6, (x, y) => (y === 12 ? "timber:1.75" : "timber:1.25"));
  for (let z = -10; z < 10; z++) { const y = 15 + (z > 3 ? 1 : 0) + (z > 8 ? 1 : 0); g.box(-24, 14, z, 23, y, z, (x, b) => (b === y ? (z === 9 ? "timber:1.5" : plank(x + 80, z, 2.25, seed)) : "timber:1.25")); }
  const two = [-1, 1]; two.forEach((s, i) => { const x = s * 12 - 6, k = (seed + i) % 4; if (k === 3) { ["red:1.75", "sea:1.75", "green:2"].forEach((c, n) => g.box(x + n, 16 + n * 2, -5, x + 9 - n, 17 + n * 2, 1, (u, y, z) => (u === x + 9 - n || z === -5 ? "cream:2.5" : c))); } else openBook(g, x, 16, -7); g.box(x + 13, 17, 5, x + 15, 19, 7, "slate:1").box(x + 14, 20, 6, x + 14, 25, 6, "cream:3"); });
  return g;
}
// 小ネタの棚。買われた段は見え、まだの段は布で伏せる（PLAN.md）
export function veiled(w, rows, seed = 0) {
  const g = new Grid(-1, 0, 0, w + 1, rows * 17 + 10, 11), n = Math.round(w / 18), bw = (w - 2) / n; g.box(0, 0, 0, w - 1, rows * 17 + 2, 0, "timber:0.75").box(-1, rows * 17 + 2, 0, w, rows * 17 + 5, 9, (_, y) => (y > rows * 17 + 4 ? "timber:2.5" : "timber:1.5"));
  for (let r = 0; r <= rows; r++) g.box(0, r * 17, 0, w - 1, r * 17 + 1, 8, (_, y, z) => (z === 8 ? "timber:2.25" : "timber:1.25")); for (let i = 0; i <= n; i++) { const x = Math.round(i * bw); g.box(x, 0, 0, x + 1, rows * 17 + 1, 8, "timber:1.5"); }
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) { const x0 = Math.round(i * bw) + 2, x1 = Math.round((i + 1) * bw) - 1, y0 = r * 17 + 2, k = hash(i, r, seed);
    if (k > 0.42) { const c = ["plum", "red", "sea"][Math.floor(hash(i, r, seed + 1) * 3)]; g.box(x0, y0 + 13, 8, x1, y0 + 14, 9, "gold:1.75").box(x0, y0 + 1, 8, x1, y0 + 12, 9, (x, y, z) => (z === 9 ? (mod(x - x0, 4) === 0 ? null : `${c}:${y === y0 + 1 ? 1 : 2}`) : `${c}:1`)); }
    else { const c = ["gold", "green", "rose", "bronze"][Math.floor(hash(r, i, seed + 2) * 4)], m = (x0 + x1) >> 1; g.box(m - 5, y0, 3, m + 5, y0 + 9, 4, (x, y) => (Math.abs(x - m) > 4 || y === y0 || y === y0 + 9 ? `${c}:2.25` : "cream:3")).box(m - 2, y0 + 3, 5, m + 1, y0 + 6, 5, `${c}:1.5`); } }
  return g;
}
// 航路の海図の卓。島と点線の航路、船の駒と旗の針。新しい航路だけを金の線で引く
export function routeTable() {
  const g = new Grid(-26, 0, -18, 26, 36, 18); for (const x of [-21, 18]) for (const z of [-13, 10]) g.box(x, 0, z, x + 2, 13, z + 2, "timber:1"); g.box(-24, 14, -16, 23, 16, 15, (x, y) => (y === 16 ? "timber:2.25" : "timber:1.25"));
  const isle = (x, z) => Math.hypot((x + 15) / 1.6, z + 7) < 4 || Math.hypot(x - 14, (z + 6) * 1.3) < 5 || Math.hypot((x - 12) / 1.5, z - 9) < 3.4; g.box(-22, 17, -14, 21, 17, 13, (x, _, z) => (x === -22 || x === 21 || z === -14 || z === 13 ? "gold:1.75" : isle(x, z) ? "rope:2.25" : (x + z) % 11 === 0 ? "sea:1.75" : "sea:2.25"));
  const path = (P, c) => P.slice(1).forEach((b, i) => { const a = P[i], n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); for (let k = 0; k <= n; k++) if (k % 3 < 2) g.set(Math.round(a[0] + ((b[0] - a[0]) * k) / n), 17, Math.round(a[1] + ((b[1] - a[1]) * k) / n), c); }); path([[-8, -6], [0, -9], [8, -7]], "cream:3"); path([[-14, -2], [-6, 5], [6, 9]], "red:2.25"); path([[-18, 10], [-6, 9], [2, 2], [10, -1]], "gold:2.5");
  const ship = (x, z, c) => g.box(x - 3, 18, z - 1, x + 3, 19, z, "timber:2").box(x, 20, z, x, 26, z, "timber:1.5").box(x + 1, 21, z, x + 3, 25, z, c); ship(-1, -9, "cream:3"); ship(-6, 6, "red:2.25"); ship(4, 1, "gold:2.5"); for (const [x, z, c] of [[-15, -8, "red:2"], [14, -7, "sea:3"], [12, 9, "gold:2.25"]]) g.box(x, 18, z, x, 26, z, "steel:2").box(x + 1, 23, z, x + 4, 26, z, c); return g;
}
// 名前や順を刻む板。文字は label を重ねる
export function plaque(w, h, crest = "gold") { const g = new Grid(-w - 4, 0, -1, w + 4, h + 14, 5); g.box(-w - 3, 0, 0, w + 2, h + 5, 2, (x, y) => (Math.min(x + w + 3, w + 2 - x, y, h + 5 - y) < 3 ? "gold:1.75" : "sea:0.5")).box(-w - 4, h + 4, 0, w + 3, h + 6, 4, "lime:2.5").box(-w - 4, -1, 0, w + 3, 1, 4, "lime:2.25"); for (let x = -7; x < 7; x++) for (let y = 0; y < 8; y++) if (Math.abs(x + 0.5) + y < 8) g.box(x, h + 7 + y, 1, x, h + 7 + y, 2, y < 5 && Math.abs(x + 0.5) < 3 ? "red:2" : `${crest}:2`); return g; }
