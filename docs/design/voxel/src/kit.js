// 建物の部品。壁の 4 面を同じ書き方で扱い、窓・扉・列柱・日よけ・瓦を組み合わせて建てる。
// 様式は、石灰岩の腰と隅石、日に焼けた漆喰、尖ったアーチ、浅い赤瓦（WORLD_CONCEPT.md の海洋共和国の港町）。
import { hash } from "./grid.js";
import { brick } from "./pieces.js";

export const q = n => Math.round(n * 4) / 4;
export const mod = (a, n) => ((a % n) + n) % n;
export const iron = "slate:0.5";
export const planks = (u, y) => `timber:${mod(u, 4) === 0 ? 0.5 : hash(Math.floor(u / 4), 3) > 0.5 ? 2 : 1.6}`;

// 壁の 1 面。u は壁に沿った向き、d は外へ出る量（0 が壁の表、負は中）
export function side(g, b, s) {
  const p = { S: (u, y, d) => [u, y, b.z1 + d], N: (u, y, d) => [u, y, b.z0 - d], E: (u, y, d) => [b.x1 + d, y, u], W: (u, y, d) => [b.x0 - d, y, u] }[s];
  const f = {
    s, u0: s === "S" || s === "N" ? b.x0 : b.z0, u1: s === "S" || s === "N" ? b.x1 : b.z1,
    put: (u, y, d, c) => g.set(...p(u, y, d), c), cut: (u, y, d) => g.del(...p(u, y, d)),
    box(u0, y0, d0, u1, y1, d1, c) {
      for (let u = Math.round(u0); u <= u1; u++) for (let y = y0; y <= y1; y++) for (let d = d0; d <= d1; d++) f.put(u, y, d, typeof c === "function" ? c(u, y, d) : c);
      return f;
    },
  };
  f.mid = (f.u0 + f.u1 + 1) / 2;
  return f;
}
export const sides = (g, b, list = "SNEW") => [...list].map(s => side(g, b, s));

// 石灰岩の石積み
export const lime = (u, y, seed = 0, base = 2, o = {}) => brick("lime", u, y, { w: 14, h: 7, seed, base, ...o }) ?? `lime:${Math.max(0.5, base - 1)}`;
// 漆喰。塊の濃淡と、下の方だけ剥がれて見える煉瓦
export const plaster = (mat, seed) => (u, y) => {
  const a = hash(u >> 3, y >> 2, seed), bare = y < 30 && hash(u >> 4, y >> 3, seed + 5) > 0.86 && hash(u >> 2, y >> 1, seed + 6) > 0.25;
  return bare ? brick("hide", u, y, { w: 8, h: 4, seed, base: 1.4 }) ?? "hide:0.5" : `${mat}:${q(2 + (a > 0.8 ? 0.25 : a < 0.14 ? -0.25 : 0))}`;
};

// 壁 4 面。厚みは t。中は空洞のまま（外からは見えない）
export function walls(g, b, y0, y1, { mat = "ochre", seed = 1, plinth = 10, quoin = true, t = 5, courses = [], paint } = {}) {
  const skin = paint ?? (mat === "lime" ? (u, y) => lime(u, y, seed) : plaster(mat, seed));
  for (const f of sides(g, b)) {
    for (let u = f.u0; u <= f.u1; u++) for (let y = y0; y <= y1; y++) {
      const e = Math.min(u - f.u0, f.u1 - u), row = Math.floor(y / 7), long = mod(row, 2) ? 8 : 5;
      const c = quoin && e < long ? `lime:${mod(y, 7) === 0 || e === long - 1 ? 1.25 : q(2.25 + (hash(row, seed) - 0.5) * 0.5)}` : skin(u, y);
      f.put(u, y, 0, c);
      for (let d = 1; d < t; d++) f.put(u, y, -d, `${mat}:1`);
    }
    if (plinth) f.box(f.u0 - 1, y0, 1, f.u1 + 1, y0 + plinth, 1, (u, y) => (y === y0 + plinth ? "lime:2.75" : lime(u, y, seed + 2, 1.75)));
    for (const y of courses) f.box(f.u0 - 1, y, 1, f.u1 + 1, y + 2, 1, (u, v) => `lime:${v === y + 2 ? 2.75 : v === y ? 1.25 : 2}`);
  }
  return g;
}
// 軒を支える持ち送りと蛇腹
export function cornice(g, b, y, out = 3) {
  for (const f of sides(g, b)) {
    f.box(f.u0 - out, y, 1, f.u1 + out, y + 1, out, (u, v) => `lime:${v === y + 1 ? 2.75 : 1.75}`);
    for (let u = f.u0 + 2; u < f.u1 - 2; u += 7) f.box(u, y - 4, 1, u + 2, y - 1, 2, (_, v) => `lime:${v < y - 2 ? 1.25 : 2}`);
  }
}

// 穴の形。"round" は半円、"point" は先の尖った船底形、"flat" は四角
const hole = (cu, y0, w, h, kind) => (u, y) => {
  const dx = Math.abs(u + 0.5 - cu), r = w / 2;
  if (y < y0 || y >= y0 + h || dx > r) return false;
  if (kind === "flat") return true;
  const rise = kind === "point" ? w * 0.72 : r, t = (y + 0.5 - (y0 + h - rise)) / rise;
  return t <= 0 || (kind === "point" ? dx <= r * (1 - t ** 1.7) + 0.35 : dx * dx + (t * r) ** 2 <= r * r + 0.5);
};
export function opening(f, cu, y0, { w = 12, h = 20, kind = "round", depth = 2, rim = 2, inside, frame = "lime" }) {
  const a = hole(cu, y0, w, h, kind), b = hole(cu, y0, w + rim * 2, h + rim, kind);
  for (let u = Math.floor(cu - w / 2 - rim); u <= cu + w / 2 + rim; u++) for (let y = y0; y < y0 + h + rim; y++) {
    if (a(u, y)) { for (let d = 1; d > -depth; d--) f.cut(u, y, d); f.put(u, y, -depth, inside(u - Math.floor(cu), y - y0, u, y)); }
    else if (rim && b(u, y)) f.put(u, y, 1, `${frame}:${mod(Math.floor(y / 5) + (u < cu ? 0 : 1), 2) ? 2.5 : 2}`);
  }
}
export function win(f, cu, y0, { w = 10, h = 18, kind = "round", shut, box = false, dark = false, balcony = false, half = false } = {}) {
  const glass = dark ? "sea" : "pane";
  opening(f, cu, y0, { w, h, kind, inside: (u, y) => (u === 0 || u === -1 && w > 11 || mod(y, 7) === 6 ? "timber:1" : `${glass}:${dark ? 0.75 : u + y > h * 0.6 ? 2 : 1.25}`) });
  f.box(cu - w / 2 - 3, y0 - 2, 1, cu + w / 2 + 2, y0 - 1, 3, (_, y) => `lime:${y === y0 - 1 ? 2.75 : 1.5}`);
  if (shut) for (const s of [-1, 1]) {
    const a = s < 0 ? cu - w / 2 - 2 - w * 0.5 : cu + w / 2 + 2, z = a + w * 0.5 - 1, top = y0 + h - 1 - (kind === "flat" ? 0 : 3);
    if (half && s > 0) f.box(a, y0, 1, a + 1, top, w * 0.5, (_, y) => `${shut}:${mod(y, 3) === 0 ? 0.75 : 1.75}`);
    else f.box(a, y0, 1, z, top, 1, (u, y) => `${shut}:${u === Math.round(a) || u >= z - 0.5 || y === top || y === y0 ? 2 : mod(y, 3) === 0 ? 0.75 : 1.5}`);
  }
  if (box) {
    f.box(cu - w / 2 - 1, y0 - 4, 2, cu + w / 2, y0, 5, (_, y) => `hide:${y === y0 ? 1.75 : 1}`);
    for (let i = 0; i < w; i += 2) { const u = cu - w / 2 + i, t = Math.floor(hash(i, Math.floor(cu), y0) * 3); f.box(u, y0 + 1, 3, u + 1, y0 + 2 + t, 4, `grass:${1 + hash(i, 4)}`); if (i % 3 !== 1) f.box(u, y0 + 2 + t, 4, u + 1, y0 + 3 + t, 5, hash(i, Math.floor(cu)) > 0.4 ? "red:3" : "cream:3"); if (hash(i, 9) > 0.5) f.box(u, y0 - 6, 6, u, y0 - 1, 6, "grass:1.5"); }
  }
  if (balcony) rail(f, cu - w / 2 - 6, cu + w / 2 + 5, y0 - 3, 8);
}
// 露台と手すり
export function rail(f, a, z, y, out) {
  f.box(a, y - 2, 1, z, y, out, (_, v) => `lime:${v === y ? 2.75 : 1.75}`);
  for (const u of [a + 3, z - 4]) f.box(u, y - 7, 1, u + 2, y - 3, 4, "lime:1.5");
  for (let u = Math.round(a); u <= z; u++) for (let d = 1; d <= out; d++) {
    if (d < out && u > a && u < z) continue;
    f.put(u, y + 9, d, "lime:2.75"); f.put(u, y + 8, d, "lime:2");
    if (mod(d === out ? u - Math.round(a) : d, 4) < 2) f.box(u, y + 1, d, u, y + 7, d, "lime:2.25");
  }
}
export function door(f, cu, { w = 18, h = 34, y = 0, kind = "round", mat, steps = 2 } = {}) {
  opening(f, cu, y, { w, h, kind, depth: 3, rim: 3, inside: (u, v) => (v === 7 || v === h - 13 ? iron : u === 0 ? "timber:0.25" : (u === 2 || u === -2) && v > 13 && v < 17 ? "gold:2" : mat ? `${mat}:${mod(u, 4) === 0 ? 0.75 : 1.75}` : planks(u + 40, v)) });
  for (let i = 0; i < steps; i++) f.box(cu - w / 2 - 5 - i * 2, y, 2 + i * 3, cu + w / 2 + 4 + i * 2, y + steps - 1 - i, 4 + i * 3, (_, v) => `lime:${v === y + steps - 1 - i ? 2.5 : 1.5}`);
}
// 列柱廊。奥に暗がりを作り、足元に品物を見せる
export function arcade(f, a, z, y0, n, { h = 34, kind = "round", depth = 9, pier = 5, inside } = {}) {
  const step = (z - a + 1) / n;
  for (let i = 0; i < n; i++) opening(f, Math.round(a + step * (i + 0.5)), y0, { w: Math.floor(step - pier), h, kind, depth, rim: 2, inside: inside ?? ((u, y) => (y > h * 0.62 ? "timber:0.25" : y < 12 ? "leather:0.75" : "leather:0.25")) });
  for (let i = 0; i <= n; i++) { const u = Math.round(a + step * i); for (const [y, c] of [[y0, 2.5], [y0 + 1, 1.75], [y0 + Math.floor(h * 0.5), 2.75]]) f.box(u - pier / 2, y, 1, u + pier / 2 - 1, y + 1, 2, `lime:${c}`); }
}
// 縞の日よけ。裾は波形
export function awning(f, a, z, y, out, [c1, c2]) {
  for (let u = Math.round(a); u <= z; u++) {
    const c = mod(Math.floor((u - Math.round(a)) / 5), 2) ? c1 : c2, e = mod(u - Math.round(a), 5);
    for (let d = 1; d <= out; d++) f.put(u, y - (d >> 1), d, c);
    f.box(u, y - (out >> 1) - (e === 0 || e === 4 ? 2 : 3), out + 1, u, y - (out >> 1), out + 1, c);
  }
  for (const u of [a + 1, z - 1]) for (let d = 1; d < out; d++) f.put(Math.round(u), y - (out >> 1) - 1, d, iron);
}
export function lantern(f, u, y) {
  f.box(u, y + 9, 1, u, y + 10, 5, iron).box(u - 1, y, 3, u + 1, y + 7, 5, (_, v, d) => (v === y || v === y + 7 ? iron : "glow:1.5"));
  f.put(u, y + 8, 4, iron);
}
export function hanging(f, u, y, art, bg = "timber:1.25") {
  f.box(u, y + 15, 1, u + 1, y + 16, 18, iron);
  for (let i = 0; i < 13; i++) for (let j = 0; j < 14; j++) {
    const edge = i === 0 || i === 12 || j === 0 || j === 13, c = art[12 - j]?.[i - 1];
    for (const k of [0, 1]) f.put(u + k, y + j, 4 + i, edge ? "gold:1.5" : c && c !== "." ? { g: "gold:2.5", w: "cream:3", b: "sea:2", r: "red:2" }[c] : bg);
  }
}

// 丸瓦の色。u は軒に沿った向き、r は軒からの段
export const tileOf = (mat, seed) => (u, r) => {
  const e = mod(u, 5), n = hash(Math.floor(u / 5), r >> 1, seed);
  return `${mat}:${q(e === 0 ? 0.85 : 1.6 + (e === 2 || e === 3 ? 0.45 : 0) + (n > 0.82 ? 0.5 : n < 0.16 ? -0.4 : 0) + (r === 0 ? 0.25 : 0))}`;
};
// 寄せ棟。四方の軒から内へ登る。top は、途中で平らに止める段
export function hip(g, b, y, { mat = "red", out = 6, run = 3, rise = 2, seed = 1, top = 99 } = {}) {
  const t = tileOf(mat, seed);
  let r = 0, X0 = b.x0 - out, X1 = b.x1 + out, Z0 = b.z0 - out, Z1 = b.z1 + out;
  g.box(X0, y - 1, Z0, X1, y - 1, Z1, (x, _, z) => (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 ? `timber:${mod(x + z, 6) < 2 ? 0.5 : 1.25}` : null));
  for (; r < top && X1 - X0 >= 1 && Z1 - Z0 >= 1; r++, X0 += run, X1 -= run, Z0 += run, Z1 -= run) {
    const last = X1 - X0 < run * 2 || Z1 - Z0 < run * 2;
    for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) {
      const ex = Math.min(x - X0, X1 - x), ez = Math.min(z - Z0, Z1 - z), e = Math.min(ex, ez);
      if (e > run && !last && r !== top - 1) { x = X1 - run - 1; continue; }
      const c = last ? `${mat}:2.5` : Math.abs(ex - ez) < 1.5 && e <= run ? `${mat}:2.5` : t(ex < ez ? z + 500 : x + 500, r);
      for (let k = 0; k < rise; k++) g.set(x, y + r * rise + k, z, c);
    }
  }
  return { y: y + r * rise, x0: X0, x1: X1, z0: Z0, z1: Z1 };
}
// 切り妻。棟は x の向き（along = "z" で奥行きの向き）
export function gable(g, b, y, { mat = "red", wall = "ochre", out = 5, run = 3, rise = 2, seed = 1, along = "x" } = {}) {
  const t = tileOf(mat, seed), ax = along === "x", a0 = ax ? b.z0 : b.x0, a1 = ax ? b.z1 : b.x1, l0 = ax ? b.x0 : b.z0, l1 = ax ? b.x1 : b.z1;
  const set = (l, yy, a, c) => (ax ? g.set(l, yy, a, c) : g.set(a, yy, l, c)), skin = plaster(wall, seed);
  let r = 0, A = a0 - out, Z = a1 + out;
  for (; Z >= A; r++, A += run, Z -= run) {
    for (let a = Math.max(a0, A + run); a <= Math.min(a1, Z - run); a++) for (let k = 0; k < rise; k++) for (let d = 0; d < 3; d++) { const c = skin(a + 60, y + r * rise + 40); set(l0 + d, y + r * rise + k, a, c); set(l1 - d, y + r * rise + k, a, c); }
    for (let l = l0 - 4; l <= l1 + 4; l++) for (let k = 0; k <= rise; k++) for (let i = 0; i <= run; i++) {
      const c = l < l0 - 2 || l > l1 + 2 ? `lime:${k ? 2.25 : 1.5}` : Z - A <= run * 2 ? `${mat}:2.5` : t(l + 500, r);
      if (A + i <= Z) set(l, y + r * rise + k - 1, A + i, c); if (Z - i >= A) set(l, y + r * rise + k - 1, Z - i, c);
    }
  }
  return y + r * rise;
}
// 円い塔の壁。paint(u, y) の u は円周に沿った向き
export function ring(g, cx, cz, r, y0, y1, paint, t = 4) {
  const R = Math.ceil(r);
  for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) {
    const d = Math.hypot(x + 0.5, z + 0.5);
    if (d > r || d < r - t) continue;
    const u = Math.floor((Math.atan2(x + 0.5, z + 0.5) + Math.PI) * r);
    for (let y = y0; y <= y1; y++) { const c = paint(u, y, d > r - 1.3); if (c) g.set(cx + x, y, cz + z, c); }
  }
}
// 丸屋根。背の比を h で決める
export function dome(g, cx, cz, r, y, h, mat = "bronze") {
  for (let k = 0; k < h; k++) {
    const s = r * Math.sqrt(1 - (k / h) ** 2), R = Math.ceil(s);
    for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x + 0.5, z + 0.5); if (d > s || (d < s - 5 && k < h - 3)) continue;
      const a = Math.floor((Math.atan2(x + 0.5, z + 0.5) + Math.PI) * 16 / (Math.PI * 2) * 4);
      g.set(cx + x, y + k, cz + z, `${mat}:${q(mod(a, 4) === 0 ? 2.5 : 1.25 + (k / h) * 0.75 + (hash(a, k >> 2, 3) - 0.5) * 0.4)}`);
    }
  }
}
export function chimney(g, x, z, y0, y1) {
  (g.warm ??= []).push([x + 4, z + 4]); // 冬に、まわりの雪が溶ける所
  g.box(x, y0, z, x + 7, y1, z + 7, (a, y, c) => brick("hide", a + c, y, { w: 7, h: 4, base: 1.4 }) ?? "hide:0.5");
  g.box(x - 1, y1 - 8, z - 1, x + 8, y1 - 7, z + 8, "lime:2").box(x - 2, y1 - 1, z - 2, x + 9, y1, z + 9, "lime:2.25").box(x - 1, y1 + 1, z - 1, x + 8, y1 + 3, z + 8, "red:1.75").box(x + 1, y1 + 4, z + 1, x + 6, y1 + 4, z + 6, "red:2.5");
}
