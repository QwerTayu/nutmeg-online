// 冬の雪。上から見た高さの表（1 升 = 1 列）に厚みを足し、上の面と、段差に見える側面だけを作る。
// 雪は空に向いた面にだけ積もる。軒の下、煙突のまわり、幹の根元、人の通る道には積もらない。
import * as THREE from "three";
import { color, hash, shade } from "./grid.js";
import { blur } from "./seasons.js";

const NONE = -9999, TONES = ["mist:3", "mist:2.75", "mist:2.5"].map(color); // 新しい雪・日陰の雪・踏まれた雪
const corner = (a, b, c) => (a && b ? 0 : 3 - a - b - c);

// 面をためる入れ物。足りなくなったら倍に広げる
export class Skin {
  constructor() { this.n = 0; this.max = 1 << 14; this.parts = []; this.pos = new Float32Array(this.max * 12); this.nor = new Float32Array(this.max * 12); this.col = new Float32Array(this.max * 12); }
  // 4 つの角 p（x, y, z の並び）、向き n、色 c、角ごとの陰 ao
  quad(p, nx, ny, nz, c, ao, at) {
    if (this.n === this.max) { this.max *= 2; for (const k of ["pos", "nor", "col"]) { const a = new Float32Array(this.max * 12); a.set(this[k]); this[k] = a; } }
    const o = this.n++ * 12, { x = 0, y = 0, z = 0, c: cs = 1, s: sn = 0, k = 1 } = at;
    for (let i = 0; i < 12; i += 3) {
      const a = p[i] * k, b = p[i + 2] * k;
      this.pos[o + i] = a * cs + b * sn + x; this.pos[o + i + 1] = p[i + 1] * k + y; this.pos[o + i + 2] = b * cs - a * sn + z;
      this.nor[o + i] = nx * cs + nz * sn; this.nor[o + i + 1] = ny; this.nor[o + i + 2] = nz * cs - nx * sn;
      shade(this.col, o + i, c, ao[i / 3]);
    }
  }
  // owner の建物が隠れたら、その分だけ薄く描けるように、範囲を覚えておく
  part(owner, make) { const from = this.n; make(); this.parts.push([owner, from * 6, (this.n - from) * 6]); }
  mesh(material) {
    const g = new THREE.BufferGeometry(), idx = new Uint32Array(this.n * 6);
    for (let i = 0; i < this.n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    for (const [k, n] of [["pos", "position"], ["nor", "normal"], ["col", "color"]]) g.setAttribute(n, new THREE.BufferAttribute(this[k].slice(0, this.n * 12), 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.frustumCulled = false; return m;
  }
}

// 高さの表 top と厚みの表 dep（下 4 桁が厚み、上が色の番号）を面にする。1 升は s ボクセル。同じ高さと陰の面は 1 枚に結合する
function layer(skin, w, d, top, dep, s, at) {
  const W = w + 2, surf = new Int16Array(W * (d + 2)).fill(NONE), mask = new Int32Array(w * d), id = (x, z) => (z + 1) * W + x + 1;
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) { const i = z * w + x; surf[id(x, z)] = top[i] + (dep[i] & 15); }
  const p = new Array(12), box = (...v) => { for (let i = 0; i < 12; i++) p[i] = v[i]; };
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const i = z * w + x, t = dep[i] & 15; if (!t) continue;
    const j = id(x, z), h = surf[j], u = n => surf[j + n] > h, L = u(-1), R = u(1), B = u(-W), F = u(W);
    mask[i] = ((h + 200) << 10) | ((dep[i] >> 4) << 8) | corner(L, B, u(-W - 1)) | (corner(L, F, u(W - 1)) << 2) | (corner(R, F, u(W + 1)) << 4) | (corner(R, B, u(1 - W)) << 6);
  }
  for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const m = mask[z * w + x]; if (!m) continue;
    const a = [m & 3, (m >> 2) & 3, (m >> 4) & 3, (m >> 6) & 3]; let n = 1, k = 1;
    if (a[0] === a[3] && a[1] === a[2]) while (x + n < w && mask[z * w + x + n] === m) n++;
    if (a[0] === a[1] && a[3] === a[2]) grow: while (z + k < d) { for (let e = 0; e < n; e++) if (mask[(z + k) * w + x + e] !== m) break grow; k++; }
    for (let e = 0; e < k; e++) mask.fill(0, (z + e) * w + x, (z + e) * w + x + n);
    const y = (m >> 10) - 200, x0 = x * s, x1 = (x + n) * s, z0 = z * s, z1 = (z + k) * s;
    box(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0); skin.quad(p, 0, 1, 0, TONES[(m >> 8) & 3], a, at);
  }
  // 側面。隣が低い所だけに、同じ高さの続きを 1 枚で張る
  for (const [ax, dir] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const step = ax ? dir * W : dir, lines = ax ? d : w, len = ax ? w : d;
    for (let l = 0; l < lines; l++) for (let e = 0, run = 0, key = 0; e <= len; e++) {
      let now = 0;
      if (e < len) { const x = ax ? e : l, z = ax ? l : e, i = z * w + x; if (dep[i] & 15) { const j = id(x, z), h = surf[j], n = surf[j + step]; if (n < h) { const lo = Math.max(top[i], n); now = ((h + 200) << 14) | ((lo + 200) << 4) | ((dep[i] >> 4) << 1) | (n >= top[i] ? 1 : 0); } } }
      if (now === key) continue;
      if (key) {
        const h = (key >> 14) - 200, y = ((key >> 4) & 1023) - 200, c = TONES[(key >> 1) & 3], b = key & 1 ? 1 : 3, f = (l + (dir > 0 ? 1 : 0)) * s, e0 = run * s, e1 = e * s;
        if (ax) { if (dir > 0) { box(e0, y, f, e1, y, f, e1, h, f, e0, h, f); skin.quad(p, 0, 0, 1, c, [b, b, 3, 3], at); } else { box(e0, y, f, e0, h, f, e1, h, f, e1, y, f); skin.quad(p, 0, 0, -1, c, [b, 3, 3, b], at); } }
        else if (dir > 0) { box(f, y, e0, f, h, e0, f, h, e1, f, y, e1); skin.quad(p, 1, 0, 0, c, [b, 3, 3, b], at); } else { box(f, y, e0, f, y, e1, f, h, e1, f, h, e0); skin.quad(p, -1, 0, 0, c, [b, b, 3, 3], at); }
      }
      key = now; run = e;
    }
  }
}

// 建物と小物の雪。組み上がった形の、上向きの面から高さを拾う。bare は積もりにくさ（大きいほど地が見える）、deep は厚み。
// foot(x, z) が真の所では、低い段（人が踏む所）を空ける。cover(x, z, y) には、軒の下になる所を知らせる
export function drape(skin, o, { x = 0, y = 0, z = 0, ry = 0, k = 1 } = {}, { bare = 0.4, deep = 2, foot, cover } = {}) {
  const geos = o.children.map(m => m.geometry).filter(g => g?.attributes.color), box = new THREE.Box3();
  for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox); }
  const x0 = Math.round(box.min.x), z0 = Math.round(box.min.z), w = Math.round(box.max.x) - x0, d = Math.round(box.max.z) - z0, top = new Int16Array(w * d).fill(NONE), dep = new Uint8Array(w * d);
  for (const g of geos) {
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 12) if (n[i + 1] > 0.5) for (let c = p[i + 2] - z0; c < p[i + 8] - z0; c++) for (let a = p[i] - x0; a < p[i + 6] - x0; a++) { const j = c * w + a; if (top[j] < p[i + 1]) top[j] = p[i + 1]; }
  }
  const cs = Math.cos(ry), sn = Math.sin(ry), warm = o.userData.warm ?? [];
  for (let c = 0; c < d; c++) for (let a = 0; a < w; a++) {
    const i = c * w + a, h = top[i]; if (h === NONE) continue;
    const lx = (a + x0 + 0.5) * k, lz = (c + z0 + 0.5) * k, wx = lx * cs + lz * sn + x, wz = lz * cs - lx * sn + z; cover?.(wx, wz, h);
    if (foot && h < 16 && foot(wx, wz)) continue;
    // 平らか、なだらかな所にだけ残る。細い縁や急な面からは落ちる
    const near = (j, ok) => (ok && Math.abs(top[j] - h) < 2 ? 1 : 0), hold = near(i - 1, a > 0) + near(i + 1, a < w - 1) + near(i - w, c > 0) + near(i + w, c < d - 1);
    if (hold < 3) continue;
    const u = Math.floor(wx / 2) * 2, v = Math.floor(wz / 2) * 2, n = blur(u, v, 17, 21) * 0.62 + blur(u, v, 6, 22) * 0.38; let heat = 99; for (const [e, f] of warm) heat = Math.min(heat, Math.hypot(a + x0 - e, c + z0 - f));
    const t = heat < 9 ? 0 : n > bare + 0.07 && heat > 13 ? deep : n > bare ? 1 : 0; if (t) dep[i] = t | ((blur(u, v, 40, 23) > 0.55 ? 1 : 0) << 4);
  }
  layer(skin, w, d, top, dep, 1, { x: x + (x0 * cs + z0 * sn) * k, y, z: z + (z0 * cs - x0 * sn) * k, c: cs, s: sn, k });
}

// いちばん近い印までの距離（升の数）。2 回の走査で広げる
function spread(on, M) {
  const d = Float32Array.from(on, v => (v ? 0 : 99)), g = (x, z) => (x < 0 || z < 0 || x >= M || z >= M ? 99 : d[z * M + x]);
  for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) { const i = z * M + x; if (d[i]) d[i] = Math.min(d[i], g(x - 1, z) + 1, g(x, z - 1) + 1, g(x - 1, z - 1) + 1.41, g(x + 1, z - 1) + 1.41); }
  for (let z = M - 1; z >= 0; z--) for (let x = M - 1; x >= 0; x--) { const i = z * M + x; if (d[i]) d[i] = Math.min(d[i], g(x + 1, z) + 1, g(x, z + 1) + 1, g(x + 1, z + 1) + 1.41, g(x - 1, z + 1) + 1.41); }
  return d;
}

// 人が踏み固めた道。広場と通りと桟橋のほかに、扉から通りまでを空ける。[左, 上, 右, 下, 幅]（マス）
const PATHS = [
  [10.5, 25.4, 10.5, 27.2, 0.8], [3.5, 25.2, 3.5, 27.2, 0.8], [26.5, 35, 26.5, 36.2, 0.9], [21.5, 43.4, 34.3, 43.4, 1], [31, 36, 36.4, 34.6, 0.9], [38, 21.7, 38, 22.5, 0.9], [38, 22.5, 42.4, 22.5, 0.8], // 酒場・学舎・案内所・市場・屋台・図書館
  [26.4, 7.4, 23.7, 10.9, 0.9], [23.7, 10.9, 2.4, 10.9, 0.8], [12.5, 10.9, 12.5, 6.2, 0.7], [12.5, 6.2, 2.6, 6.2, 0.6], [27.4, 7.6, 28.6, 11.5, 0.8], [28.6, 11.55, 41, 11.55, 0.8], [41, 11.55, 47.5, 11.2, 0.7], [47.5, 11.2, 47.5, 5.4, 0.7], // 丘
  ...[15, 19, 23, 30, 34, 38].map(y => [46, y + 3.3, 44.2, y + 3.3, 0.8]), ...[29, 33, 38].map(y => [40, y + 3.3, 43.4, y + 3.3, 0.8]), // 工房
  [43.6, 43.6, 41.4, 44.3, 0.9], [39.1, 44.1, 41.6, 44.4, 1.3], [41.4, 44.4, 41.5, 45.7, 1.2], [40.5, 43.3, 41, 44.2, 1.1], // 岬
];
// 雪かきで寄せた山。[横, 縦, 半径（ボクセル）, 高さ]
const HEAPS = [[32.7, 16.2, 22, 9], [15.2, 24.6, 19, 7], [31.2, 25.8, 15, 6], [41.8, 26.4, 16, 7], [22.9, 28.8, 14, 6], [37.4, 35.2, 16, 7], [24.6, 6.4, 15, 6], [20.6, 42.2, 13, 5], [45, 28.7, 13, 5]];
// 庭を横切った人の足跡
const TRAILS = [[[36.8, 38], [35.5, 40.6], [34.7, 43]], [[28.3, 29.1], [30.3, 29.6], [33.6, 30.6], [34, 34]], [[13.3, 13.9], [12.6, 17.4], [13, 21.4]]];

// 地面の雪。1 升は 2 ボクセル。tile(x, y) は地図の文字、high(x, y) はそのマスの高さ、steps(x, y, z) は石段の上の面の高さ（石段でなければ null）、
// under は建物や荷の下になる升、trees は [横, 縦, 根元の半径]、lamps は [横, 縦]
export function field(skin, { N, T, tile, high, steps, under, trees, lamps }) {
  const M = (N * T) >> 1, H = (N * T) / 2, U = T / 2, walk = new Uint8Array(M * M), wet = new Uint8Array(M * M), kind = new Array(M * M), top = new Int16Array(M * M).fill(NONE), dep = new Uint8Array(M * M), foot = new Uint8Array(M * M);
  const each = (cx, cz, r, f) => { for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(M - 1, cz + r); z++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(M - 1, cx + r); x++) { const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz); if (d < r) f(z * M + x, d, x, z); } };
  for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
    const i = z * M + x, a = tile(Math.floor((x * 2) / T), Math.floor((z * 2) / T)), b = tile(Math.floor((x * 2 + 1) / T), Math.floor((z * 2 + 1) / T)), k = (kind[i] = a === "a" || b === "a" || !b ? "a" : a);
    if (k === "a") wet[i] = 1; else if ("dec".includes(k)) walk[i] = 1;
  }
  for (const [x0, y0, x1, y1, w] of PATHS) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * U / 2) + 1; for (let i = 0; i <= n; i++) { const x = (x0 + ((x1 - x0) * i) / n) * U, z = (y0 + ((y1 - y0) * i) / n) * U; each(x, z, (w * U) / 2 + hash(i >> 1, Math.round(x0 * 9 + y0)) * 1.6, j => { if (!wet[j]) walk[j] = 1; }); } }
  return {
    walk: (wx, wz) => walk[Math.floor((wz + H) / 2) * M + Math.floor((wx + H) / 2)] === 1,
    lay() {
      const inn = spread(walk.map(v => 1 - v), M), out = spread(walk, M), sea = spread(wet, M), add = new Float32Array(M * M), clear = new Uint8Array(M * M), base = new Uint8Array(M * M);
      for (const [x, z, r] of trees) each((x + H) / 2, (z + H) / 2, r / 2, (i, d, a, b) => { if (d < r / 2 - hash(a >> 1, b >> 1, 41) * 1.6) clear[i] = 1; }); // 幹の根元は溶ける
      for (const [x, z] of lamps) each((x + H) / 2, (z + H) / 2, 5.4, (i, d, a, b) => { base[i] = 1; add[i] = Math.max(add[i], 2.9 - d * 0.3 - hash(a >> 1, b >> 1, 42)); }); // 街灯の根元には、すくい残した雪が残る。台座（高さ 4）より低くする
      for (const [x, y, r, h] of HEAPS) each(x * U, y * U, r / 2, (i, d, a, b) => { add[i] = Math.max(add[i], h * (1 - (d / (r / 2)) ** 2) + hash(a >> 1, b >> 1, 43) * 1.5); });
      for (const line of TRAILS) { let n = 0; for (let s = 1; s < line.length; s++) { const [a, b] = line[s - 1], [c, e] = line[s], L = Math.hypot(c - a, e - b) * U, ux = ((c - a) * U) / L, uz = ((e - b) * U) / L; for (let v = 0; v < L; v += 4.6) { const side = n++ % 2 ? 1.3 : -1.3, x = Math.floor(a * U + ux * v - uz * side), z = Math.floor(b * U + uz * v + ux * side); foot[z * M + x] = 1; if (Math.abs(ux) > Math.abs(uz)) foot[z * M + x + 1] = 1; else foot[(z + 1) * M + x] = 1; } } }
      for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
        const i = z * M + x, k = kind[i]; if (k === "a") continue;
        const X = x * 2, Z = z * 2, ty = Math.floor(Z / T), up = high(Math.floor(X / T), ty), stair = steps(Math.floor(X / T), ty, Z);
        // 縁石は 1 段高い。段の外側 4 ボクセルが、石垣の笠木に当たる
        const over = (a, b) => { const tx = Math.floor((X + a) / T), tz = Math.floor((Z + b) / T); if (tx === Math.floor(X / T) && tz === ty) return 0; const n = tile(tx, tz); return !n ? 0 : steps(tx, tz, Z) !== null ? 1 : n === "a" || high(tx, tz) < up ? 2 : 0; };
        const lip = stair !== null || k === "b" || k === "c" ? 0 : Math.max(over(4, 0), over(-3, 0), over(0, 4), over(0, -3));
        top[i] = stair ?? up + (lip ? 1 : 0);
        const rough = blur(X, Z, 8, 31) * 3.4; let t = 0;
        if (under[i]) t = 0;
        else if (walk[i]) { if (inn[i] < 0.6 + rough) t = inn[i] < rough - 0.6 ? 2 : 1; } // 道は、端にだけ残る
        else {
          const n = blur(X, Z, 31, 32) * 0.66 + blur(X, Z, 9, 33) * 0.34; t = n > 0.39 ? 2 : n > 0.32 ? 1 : 0;
          const o = Math.floor(out[i]), b = blur(X, Z, 26, 34); if (o < 6 && b > 0.28 && k !== "b") t = Math.max(t, [2, 3, 4, 4, 3, 2][o] + (b > 0.62 ? 1 : 0)); // 道から寄せた雪
          if (k === "b") t = sea[i] < 5 + rough ? 0 : Math.min(1, t); // 波のかかる砂浜には残らない
        }
        if (clear[i]) t = 0;
        if (lip > 1 && !under[i]) t = Math.max(t, walk[i] ? 2 : 3); // 石垣の笠木は、人が歩かないので厚く残る
        if (add[i] >= 1 && !under[i]) t = Math.max(t, Math.floor(add[i])); if (foot[i] && t > 1) t--;
        if (base[i] && t > 3) t = 3;
        if (stair !== null && stair + t === up + 1) t--; // 石段の 1 段目は、横の石垣の笠木より低くする
        if (t && t < 3 && !lip && stair === null && k !== "b") { // 桟橋の縁の横木と杭（高さ 1〜2）、石垣の角（高さ 1）は、寄せた雪が上から包む
          const ex = X % T < 4 || X % T > T - 5, ez = Z % T < 4 || Z % T > T - 5;
          if (k === "c" ? ex || ez : ex && ez) for (const a of [-3, 0, 4]) for (const b of [-3, 0, 4]) if ((k !== "c" || !a || !b) && over(a, b)) t = 3;
        }
        if (t) dep[i] = Math.min(12, t) | ((foot[i] || (walk[i] && t < 3) ? 2 : blur(X, Z, 60, 35) > 0.56 ? 1 : 0) << 4);
      }
      layer(skin, M, M, top, dep, 2, { x: -H, z: -H });
    },
  };
}

// 小さな物の格子に、上から雪を 1 マス載せる。n は塊の大きさ、share は載る割合
export function cap(g, { n = 2, share = 0.6, seed = 0 } = {}) {
  const [x0, y0, z0] = g.min, [w, h, d] = g.size;
  for (let x = x0; x < x0 + w; x++) for (let z = z0; z < z0 + d; z++) for (let y = y0 + h - 2; y >= y0; y--) if (g.get(x, y, z) > 0) { if (hash(x >> n, z >> n, seed + (y >> 4)) < share) g.set(x, y + 1, z, "mist:3"); break; }
  return g;
}
