import { Grid, hash } from "../voxel/grid";
import { q, mod, iron, planks, tileOf } from "../voxel/kit";
import type { GridPiece } from "./shape";

// 修復の途中の円形闘技場。見本（PR #11 の arena.js の works）を写したもの。
// 扇を15度ずつ回す。仕上がった柱間だけ、両隣に隠れる面を落とす。
const BAYS = 24, STEP = (Math.PI * 2) / BAYS, TAN = Math.tan(STEP / 2), DECK = 42; // DECK は 1 段目の上の通路の高さ
const LOW = (i: number) => i < 4 || i > 19, AISLE = [4, 7, 10, 14, 17, 20];
const seam = (x: number, z: number, nx: number) => x * nx > 0 && Math.abs(x) > z * TAN - 1.2;
// 廃墟に残っていた壁の高さ（buildings.js の arena と同じ式）。ここから下は元の石灰岩、上は新しく積んだ砂岩と生成りの縁で塗り分ける
const crest = (a: number) => 16 + (0.5 + 0.5 * Math.cos((a / BAYS) * Math.PI * 2 - 0.55)) * 68 + (hash(Math.floor(a), 71) - 0.5) * 12;
const kept = (a: number, r: number) => { const c = Math.floor(crest(a) / 7); return c * 7 + (hash(Math.floor((a * STEP * r) / 10), c, 72) > 0.5 ? 7 : 0); };
const spot = (i: number, x: number) => mod(i + 12 + (x + 12.5) / 24, BAYS), isOld = (i: number, x: number, y: number) => y <= kept(spot(i, x), y < DECK ? 88 : 85);
const wall = (old: boolean, lv: number) => (old ? `lime:${q(lv - 0.75)}` : `stone:${q(lv + 0.1)}`), trim = (old: boolean, lv: number) => (old ? `lime:${q(lv - 0.55)}` : `cream:${q(lv)}`);
const block = (u: number, y: number, old: boolean) => {
  const n = Math.floor(y / 7), a = u + mod(n, 2) * 7;
  if (mod(a, 14) === 0 || mod(y, 7) === 0) return wall(old, 1.75);
  return old && hash(u >> 2, y >> 2, 75) > 0.94 ? "grass:1.5" : wall(old, 2.3 + hash(Math.floor(a / 14), n, 2) * 0.4);
};
const rock = (i: number, x: number, y: number) => block(x + 12 + i * 24, y, isOld(i, x, y));

// アーチの穴。v は床からの高さ、s は丸みの始まる高さ
const arch = (x: number, v: number, s: number) => { const dx = Math.abs(x + 0.5); return v >= 0 && dx < 7 && (v < s || dx * dx + (v - s) ** 2 < 52); };
const row = (r: number) => Math.floor((r - 44) / 7), high = (r: number) => (r < 44 ? 12 : r < 72 ? 9 + row(r) * 8 : DECK - 1);
const lattice = (x: number, y: number) => (mod(x, 5) === 2 || mod(y, 7) === 4 ? "timber:1" : `pane:${x + y > 20 ? 2 : 1.25}`);
const FILL: Record<"door" | "window" | "bare" | "stair", [number, (x: number, y: number) => string]> = {
  door: [4, (x, y) => (y === 7 || y === 19 ? iron : x === -1 ? "timber:0.25" : (x === 1 || x === -3) && y > 12 && y < 16 ? "gold:2" : planks(x + 40, y))],
  window: [3, (x, y) => (y < 11 ? planks(x + 40, y) : lattice(x, y))],
  stair: [9, () => "lime:0.75"], bare: [7, () => "lime:1"],
};

// 柱間 1 つ。x は輪に沿った向き、z は中心からの距離
function bay(i: number, done: boolean) {
  // 仕上がった左奥の5区画だけ扉・窓・階段と座面を付ける。
  const kind = !done ? "bare" : i === 17 ? "stair" : i === 15 || i === 18 ? "door" : "window";
  const seat = i < 17 ? "gold:2" : "red:2";
  const g = new Grid(-14, 0, 41, 13, 92, 92), S = i * 24 + 12, old = (x: number, y: number) => isOld(i, x, y);
  const each = (r0: number, r1: number, f: (x: number, r: number) => void) => { for (let r = r0; r <= r1; r++) for (let x = -14; x < 14; x++) if (Math.abs(x + 0.5) < (r + 1) * TAN + 0.5) f(x, r); };
  // 客席の段と通路。傷んだ段だけ新しい石に替えてある
  each(42, 87, (x, r) => {
    const h = high(r), n = row(r), o = hash(i, n, 75) > 0.3, lip = r === 42 || (r > 43 && r < 73 && (r - 44) % 7 === 0), v = hash((x + S) >> 4, n, 4) * 0.4;
    g.box(x, 0, r, x, h, r, (_, y) => (y === h ? trim(o, lip ? 2.75 : 2.1 + v) : r > 79 ? "cream:1.75" : y > h - 8 || r < 44 ? wall(o, 2 + v) : "lime:1"));
  });
  // 1 段目の外の壁と、アーチの中
  each(87, 87, (x, r) => g.box(x, 0, r, x, DECK - 1, r, (_, y) => rock(i, x, y)));
  const [deep, fill] = FILL[kind];
  for (let x = -7; x < 7; x++) for (let y = 0; y < 34; y++) if (arch(x, y, 25)) {
    g.cut(x, y, 88 - deep, x, y, 87).set(x, y, 87 - deep, fill(x, y));
    if (kind === "stair") for (let r = 79; r < 88; r++) { const h = ((87 - r) >> 1) * 3; if (y < h) g.set(x, y, r, `cream:${y === h - 1 ? 2.75 : 1.75}`); }
  }
  const ring = (y0: number, s: number, r: number) => { for (let x = -11; x < 11; x++) for (let v = -2; v < 12; v++) {
    const y = y0 + s + v, dx = Math.abs(x + 0.5), d = Math.hypot(dx, Math.max(0, v)), o = old(x, y);
    if (v < 0 ? dx > 7 : d > 7.3 && d < 10.2) g.set(x, y, r, trim(o, v < 0 ? (v < -1 ? 2 : 2.75) : mod(Math.floor(Math.atan2(v, x + 0.5) * 3.6), 2) ? 2.75 : 2));
    if (v > 0 && dx < 2 && d > 7.3) g.box(x, y, r, x, y, r + 1, trim(o, 2.75));
  } };
  // 軒の飾り。上の縁だけ明るくし、下に歯形を並べる
  const eaves = (y: number, r: number) => each(r, r + 2, (x, z) => { const o = old(x, y); if (z === r) g.set(x, y, z, trim(o, 1.75)); if (z < r + 2 && mod(x, 6) < 3) g.set(x, y + 1, z, trim(o, 2.25)); g.box(x, y + 2, z, x, y + 4, z, (_, v) => trim(o, v === y + 4 ? 2.75 : 2)); });
  ring(0, 25, 88); eaves(37, 88);
  const rail = (_: number, y: number) => `cream:${mod(y, 2) ? 2.75 : 2}`;
  if (LOW(i)) {
    // 見晴らしの通路。手すりと花箱
    each(84, 88, (x, r) => { g.set(x, DECK, r, "cream:2"); if (r === 86 && mod(x, 4) < 2) g.box(x, DECK + 1, r, x, DECK + 5, r, "cream:2.25"); if (r > 84 && r < 88) g.box(x, DECK + 6, r, x, DECK + 7, r, rail); });
    each(72, 73, (x, r) => g.box(x, DECK, r, x, DECK + 1, r, rail)); g.box(-6, DECK, 75, 5, DECK + 3, 78, (_, y) => `hide:${y > DECK + 2 ? 1.75 : 1.25}`);
    for (let x = -6; x < 6; x += 2) for (const r of [75, 77]) { const h = hash(x, r, i), y = DECK + 5 + Math.floor(h * 3); g.box(x, DECK + 4, r, x + 1, y, r + 1, `grass:${q(1.25 + h)}`); if (h > 0.4) g.box(x, y + 1, r, x + 1, y + 1, r + 1, h > 0.7 ? "red:3" : "cream:3"); }
  } else {
    // 2 段目。空の抜けるアーチと、赤瓦を載せた回廊
    each(81, 84, (x, r) => { for (let y = DECK; y < 82; y++) if (!arch(x, y - DECK, 22)) g.set(x, y, r, r === 84 ? rock(i, x, y) : r === 81 ? wall(old(x, y), 2.4) : "cream:1.75"); });
    ring(DECK, 22, 85); eaves(77, 85);
    for (let x = -7; x < 7; x++) { g.box(x, DECK + 6, 82, x, DECK + 7, 84, rail); if (mod(x, 3) === 1) g.box(x, DECK, 83, x, DECK + 5, 83, "cream:2.25"); }
    each(72, 72, (x, r) => { if (mod(x, 4) < 2) g.box(x, DECK, r, x, DECK + 5, r, "cream:2.25"); g.box(x, DECK + 6, r, x, DECK + 7, r, rail); });
    each(72, 74, (x, r) => g.box(x, 75, r, x, 77, r, "timber:1.5")); each(81, 86, (x, r) => g.box(x, 82, r, x, r > 82 ? 86 : 82, r, (_, y) => trim(old(x, y), y === 86 ? 2.75 : 2)));
    const t = tileOf("red", i + 3); each(67, 82, (x, r) => { const n = (82 - r) >> 2, y = 83 - n * 2; g.box(x, y, r, x, y + 1, r, t(x + S, 3 - n)); if (r > 70 || mod(x, 8) < 2) g.set(x, y - 1, r, "timber:1"); });
    if (done) g.box(-1, 72, 77, 0, 79, 78, iron).box(-2, 66, 76, 1, 71, 79, (x, y, z) => (y === 66 || y === 71 || ((x === -2 || x === 1) && (z === 76 || z === 79)) ? iron : "glow:1.5"));
  }
  if (done) for (let n = 0; n < 4; n++) {
    const w = (44 + n * 7) * TAN - 1, a = -w + (AISLE.includes(i) ? 4 : 0), b = w - (AISLE.includes(i + 1) ? 4 : 0), m = Math.floor((b - a + 1) / 6), x0 = Math.round((a + b) / 2 - m * 3 + 0.5);
    for (let k = 0; k < m; k++) if (hash(i, n, k) > 0.1) g.box(x0 + k * 6, 10 + n * 8, 46 + n * 7, x0 + k * 6 + 4, 10 + n * 8, 49 + n * 7, seat);
  }
  // 古い壁に残した蔦
  if (i === 14 || i === 18) for (let x = 3; x < 11; x++) for (let y = 0; y < 38; y++) { const m = x >> 1, n = y >> 1; if (y < 38 * (0.3 + 0.7 * hash(m, i)) && hash(m, n, i) > 0.3) g.box(x, y, 88, x, y, hash(m, n, 9) > 0.6 ? 90 : 89, `grass:${q(0.75 + hash(m, n, 8) * 1.5)}`); }
  return g;
}
// 柱間の境の角柱。壁から出っ張らせて、扇どうしの継ぎ目を隠す。手前では手すりの灯り、奥では回廊の柱と旗竿を持つ
function pier(k: number, { mast = k % 2 === 0, aisle = AISLE.includes(k) } = {}) {
  const g = new Grid(-6, 0, 41, 5, 116, 92), o = (y: number) => isOld(k, -12, y);
  const post = (y0: number, y1: number, r: number, head: number) => {
    g.box(-3, y0, r - 6, 2, y1, r, (_, y) => wall(o(y), mod(Math.floor(y / 7) + k, 3) ? 2.5 : 2.2));
    for (const [a, b] of [[y0, y0 + 4], [head, head + 2], [y1 - 4, y1]] as const) g.box(-4, a, r - 6, 3, b, r + 1, (_, y) => trim(o(y), y === b ? 2.75 : 2));
  };
  post(0, DECK - 1, 90, 32);
  if (LOW(k) && LOW(k - 1)) g.box(-3, DECK, 84, 2, 50, 88, "cream:2.25").box(-4, 51, 83, 3, 51, 89, "cream:2.75").box(-2, 52, 85, 1, 57, 88, (x, y, z) => (y === 52 || y === 57 || ((x === -2 || x === 1) && (z === 85 || z === 88)) ? iron : "glow:1.5")).box(-1, 58, 86, 0, 58, 87, "gold:2");
  else {
    post(DECK, 81, 87, 72); g.box(-3, 82, 82, 2, 88, 87, (_, y) => trim(o(y), y === 88 ? 2.75 : 2));
    g.box(-2, DECK, 72, 1, 71, 75, "cream:2.25").box(-3, 72, 71, 2, 74, 76, "cream:2.75").box(-3, DECK, 71, 2, DECK + 2, 76, "cream:2");
    if (mast) g.box(-1, 89, 84, 0, 112, 85, (_, y) => (mod(y, 12) < 2 ? "rope:1.5" : "timber:1.75")).box(-2, 113, 83, 1, 114, 86, "gold:2");
  }
  // 席の区分けの境の階段。段の半分の高さの石を置き、2 歩で 1 段上がる
  if (aisle) for (let n = 0; n < 4; n++) g.box(-4, 10 + n * 8, 47 + n * 7, 3, 13 + n * 8, 51 + n * 7, (_, y) => `cream:${y === 13 + n * 8 ? 3 : 1.75}`);
  return g;
}
// 正門。両脇の塔の間を、舞台まで見通せる広さで開ける。門扉は通り道の壁へ開いておく
const door2 = Math.tan(STEP), gateSeam = (x: number, z: number, nx: number) => x * nx > 0 && z < 75 && Math.abs(x) > z * door2 - 1.4;
function gate() {
  const g = new Grid(-28, 0, 41, 27, 92, 92);
  for (let z = 42; z < 91; z++) for (let x = -27; x < 27; x++) {
    const ax = Math.abs(x + 0.5), n = Math.floor(z / 9), u = x + mod(n, 2) * 6; if (ax > (z + 1) * door2 + 0.5) continue;
    if (ax < 13) g.set(x, 0, z, mod(z, 9) === 0 || mod(u, 13) === 0 ? "stone:1.25" : `cream:${q(1.6 + hash(Math.floor(u / 13), n, 6) * 0.5)}`);
    else if (z < 75) { const h = high(Math.hypot(x + 0.5, z + 0.5) * Math.cos(STEP / 2)) + 3; g.box(x, 0, z, x, h, z, (_, y) => (y > h - 2 ? "cream:2.5" : block(z, y, y < 8))); }
  }
  for (const s of [-1, 1]) {
    const a = s < 0 ? -25 : 13;
    g.box(a, 0, 75, a + 11, 34, 87, (x, y, z) => block((z === 75 || z === 87 ? x : z) + 40, y, y < 15));
    g.box(a - 1, 0, 74, a + 12, 5, 88, (_, y) => trim(true, y === 5 ? 2.75 : 2));
  }
  for (let x = -13; x < 13; x++) for (let y = 24; y < 35; y++) {
    const d = Math.hypot(x + 0.5, y - 24), key = d < 16.5; if (d < 13) continue;
    g.box(x, y, 78, x, y, key ? 86 : 85, key ? trim(false, mod(Math.floor(Math.atan2(y - 24, x + 0.5) * 4), 2) ? 2.75 : 2) : block(x + 40, y, false));
  }
  return g;
}
// 砂の床。縁に水切りの石を回す
function sand() {
  const g = new Grid(-44, 0, -44, 43, 1, 43);
  for (let z = -44; z < 44; z++) for (let x = -44; x < 44; x++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < 44) g.set(x, 0, z, d > 39 ? `cream:${q(1.6 + hash(Math.floor((Math.atan2(z, x) + 4) * 5), 3) * 0.5)}` : `rope:${q(1.75 + (hash(x >> 3, z >> 2, 6) > 0.7 ? 0.25 : 0))}`); }
  return g;
}

// 足場 1 区切り。丸太を縄で結び、板を 28 ごとに渡す（extras.js の rising と同じ組み方）
function staging(h: number, last: boolean) {
  const g = new Grid(-14, 0, 91, 14, h + 14, 103), pole = (x: number, r: number, y1: number) => g.box(x, 0, r, x + 1, y1, r + 1, (_, y) => (mod(y, 28) < 3 ? "rope:1.5" : "timber:2"));
  for (const x of last ? [-13, 12] : [-13]) { pole(x, 93, h + 6); pole(x, 100, h + 12); }
  for (let y = 28; y <= h; y += 28) g.box(-13, y, 94, 13, y, 99, (x, _, r) => (r === 97 ? "timber:0.75" : `deck:${q(1.6 + hash((x + 20) >> 4, y, r > 97 ? 1 : 0) * 1.1)}`)).box(-13, y + 11, 101, 13, y + 11, 101, "timber:1.5");
  if (last) for (let y = 0; y < 38; y++) { const r = 102 - (y >> 5); g.set(-4, y, r, "timber:2.5").set(4, y, r, "timber:2.5"); if (mod(y, 5) === 4) g.box(-3, y, r, 3, y, r, "timber:1.5"); }
  return g;
}
// 起重機。踏み車で縄を巻き、石を吊り上げる
function crane() {
  const g = new Grid(-36, 0, -10, 56, 96, 10), beam = (x0: number, y0: number, x1: number, y1: number, z: number, w: number, c: string) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) { const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n); g.box(x, y, z, x + w, y + w, z + w, c); } };
  for (const z of [-9, 7]) { g.box(-33, 0, z, 24, 2, z + 2, "timber:1.25"); beam(-26, 3, -15, 18, z, 2, "timber:1.75"); beam(-4, 3, -15, 18, z, 2, "timber:1.75"); }
  for (let x = -32; x < 4; x++) for (let y = 2; y < 38; y++) { const dx = x + 14, dy = y - 19.5, d = Math.hypot(dx, dy), a = mod(Math.atan2(dy, dx), Math.PI / 4); if (d > 13.5 && d < 16) for (const z of [-5, 4]) g.set(x, y, z, "timber:2.25"); else if (d > 12 && d <= 13.5) g.box(x, y, -5, x, y, 4, `deck:${mod(Math.floor(Math.atan2(dy, dx) * 8), 2) ? 2.25 : 1.25}`); else if (d <= 12 && Math.min(a, Math.PI / 4 - a) * d < 1) for (const z of [-5, 4]) g.set(x, y, z, "timber:1.5"); }
  g.box(-15, 18, -9, -13, 20, 9, "timber:0.75"); for (const z of [-4, 2]) beam(2, 3, 42, 84, z, 2, "timber:2"); for (const [x, y] of [[12, 23], [22, 43], [32, 64]] as const) g.box(x, y, -4, x + 2, y + 2, 4, "rope:1.5");
  beam(-14, 22, 43, 87, 0, 0, "rope:1.5"); g.box(44, 57, 0, 44, 86, 0, "rope:1.5").box(39, 46, -5, 49, 55, 4, (x, y) => (x === 44 || y === 55 ? "stone:2" : "stone:2.75")); return g;
}
// 修復の途中。左の奥は仕上がり、右は足場を組んで積んでいる所、左の手前はまだ残った壁のまま
export function arena(): GridPiece[] {
  const phase = (i: number) => (i > 14 && i < 20 ? 2 : i < 15 ? 1 : 0), more = (i: number) => (phase(i) ? (i < 5 ? 14 : 21) : 0), parts: GridPiece[] = [[sand()], [crane(), -8, 1, 6]];
  for (let i = 1; i < 23; i++) {
    const n = phase(i), g = bay(i, n > 1), t = (x: number) => Math.min(81, kept(spot(i, x), 88) + more(i));
    if (n < 2) g.cut(-14, 0, 41, 13, 92, 92, (x, y, r) => (r > 79 ? y > t(x) : r > 71 ? y > Math.min(DECK - 1, t(x)) : n === 0 && y > high(r) - (hash(i, row(r), 76) > 0.5 ? 6 : 0)));
    if (!n) for (let x = -11; x < 11; x++) for (let r = 80; r < 88; r++) if (hash((x + i * 24) >> 2, r >> 2, 77) > 0.55 && g.get(x, t(x), r)) g.set(x, t(x) + 1, r, "grass:1.75");
    // 積みかけのアーチを支える木の型枠
    if (n === 1) { const y0 = t(0) > 52 ? DECK : 0, s = y0 ? 22 : 25; for (let x = -7; x < 7; x++) for (let v = 0; v < 34; v++) if (arch(x, v, s) && (v === s || (v < s ? Math.abs(x + 0.5) > 5 : Math.hypot(x + 0.5, v - s) > 4.8))) g.box(x, y0 + v, y0 ? 82 : 84, x, y0 + v, y0 ? 83 : 86, `timber:${v === s ? 2.25 : 1.75}`); }
    parts.push([g, 0, (i & 1) * 0.05, 0, (i + 0.5) * STEP, n > 1 && phase(i - 1) > 1 && phase(i + 1) > 1 ? seam : undefined]);
  }
  for (let k = 2; k < 23; k++) {
    const done = phase(k) > 1 && phase(k - 1) > 1, g = pier(k, done ? {} : { mast: false, aisle: false }), t = kept(mod(k + 12.02, BAYS), 88) + Math.min(more(k), more(k - 1));
    if (!done) g.cut(-6, 0, 41, 5, 116, 92, (_, y, r) => y > t || (r < 81 && y >= DECK)); parts.push([g, 0, 0.1, 0, k * STEP]);
  }
  // 正門は、塔とアーチの付け根まで
  const g = gate(); g.cut(-28, 35, 41, 27, 92, 92).cut(-28, 10, 88, 27, 34, 92).cut(-13, 1, 60, 12, 34, 74);
  for (let x = -13; x < 13; x++) for (let y = 1; y < 38; y++) { const ax = Math.abs(x + 0.5), d = Math.hypot(ax, y - 24); if (y < 24 ? ax > 10 || y > 21 : d > 10.5 && d < 13) g.box(x, y, 79, x, y, 84, `timber:${y > 21 && y < 24 ? 2.25 : 1.75}`); }
  parts.push([g, 0, 0.03, 0, 0, gateSeam]);
  for (const i of [1, 2, 3, 7, 8, 9, 10, 12, 13]) parts.push([staging(i < 4 ? 56 : 84, [3, 10, 13].includes(i)), 0, (i & 1) * 0.05, 0, (i + 0.5) * STEP]);
  // 9×9 の区画の中心 z=126.5 から半ボクセル南へ。扉の前で型枠に頭が当たらない。
  return parts.map(([grid, x = 0, y = 0, z = 0, turn = 0, hide]) => [grid, x, y, z + 0.5, turn, hide]);
}
