// 古代の円形闘技場を修復したあとの姿と、そこで開く催し、修復の進み（WORLD_CONCEPT.md の「街の育ち方と建つ順」5 番）。
// 廃墟（buildings.js の arena）と同じ中心・同じ 24 の柱間で建てる。円を升目で刻むと壁が縞に見えるので、
// 柱間 1 つを 1 マス（23 ボクセル）幅の平らな扇にして、15 度ずつ回して輪にする。手前は 1 段に抑え、町から舞台と客席が見えるようにする。
import * as THREE from "three";
import { Grid, hash, solidify } from "./grid.js";
import { q, mod, iron, planks, tileOf, side, lantern, hip } from "./kit.js";
import { halos } from "./air.js";
import { arena as ruin } from "./buildings.js";
import { bunting } from "./harbor.js";
import { rug } from "./furniture.js";
import { label, materials } from "./extras.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";

const BAYS = 24, STEP = (Math.PI * 2) / BAYS, TAN = Math.tan(STEP / 2), DECK = 42; // DECK は 1 段目の上の通路の高さ
const polar = (r, k) => [Math.sin(k * STEP) * r, Math.cos(k * STEP) * r];
const LOW = i => i < 4 || i > 19, AISLE = [4, 7, 10, 14, 17, 20], SAIL = [5, 6, 7, 8, 16, 17];
// 席の区分けの色。舞台の真後ろ（10〜13）には客を入れない
const SEAT = i => (i < 4 ? "red:2" : i < 7 ? "green:2.5" : i < 10 ? "sea:2" : i < 14 ? null : i < 17 ? "gold:2" : i < 20 ? "red:2" : "sea:2");
// 1 段目の柱間の使いみち。催しの知らせ、客席へ上る階段、物置の扉、楽屋の窓、受付
const KIND = ["", "board", "stair", "door", "window", "stair", "door", "window", "door", "stair", "window", "door", "window", "door", "stair", "door", "window", "stair", "door", "window", "door", "stair", "booth", ""];

// 向きの違う格子を、素材ごとに 1 つの形へまとめる。柱間ごとに塗りを変えても、描く回数は増えない。hide は隣に隠れて見えない面
export function bake(parts) {
  const out = new THREE.Group(), by = new Map(), made = new Map(), at = new THREE.Matrix4(); out.faces = 0;
  for (const [grid, x = 0, y = 0, z = 0, ry = 0, hide] of parts) {
    if (!made.has(grid)) made.set(grid, solidify(grid));
    at.makeRotationY(ry).setPosition(x, y, z);
    for (const m of made.get(grid).children) {
      const { position: p, normal: n } = m.geometry.attributes, i = m.geometry.index.array, a = m.geometry.clone().applyMatrix4(at).attributes;
      if (!by.has(m.material)) by.set(m.material, { position: [], normal: [], color: [], idx: [], n: 0, shade: m.castShadow });
      const s = by.get(m.material);
      for (let k = 0; k < i.length; k += 6) { const v = i[k] - (i[k] % 4); if (hide?.(p.getX(v), p.getZ(v), n.getX(v))) continue; for (let j = 0; j < 6; j++) s.idx.push(i[k + j] + s.n); }
      for (const k of ["position", "normal", "color"]) s[k].push(a[k].array); s.n += p.count;
    }
  }
  for (const [material, s] of by) {
    const g = new THREE.BufferGeometry(); g.setIndex(s.idx); out.faces += s.idx.length / 6;
    for (const k of ["position", "normal", "color"]) { const all = new Float32Array(s.n * 3); let o = 0; for (const e of s[k]) { all.set(e, o); o += e.length; } g.setAttribute(k, new THREE.BufferAttribute(all, 3)); }
    const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = s.shade; out.add(m);
  }
  return out;
}
const seam = (x, z, nx) => nx !== 0 && Math.abs(x) > z * TAN - 1.2;

// 廃墟に残っていた壁の高さ（buildings.js の arena と同じ式）。ここから下は元の石灰岩、上は新しく積んだ砂岩と生成りの縁で塗り分ける
const crest = a => 16 + (0.5 + 0.5 * Math.cos((a / BAYS) * Math.PI * 2 - 0.55)) * 68 + (hash(Math.floor(a), 71) - 0.5) * 12;
const kept = (a, r) => { const c = Math.floor(crest(a) / 7); return c * 7 + (hash(Math.floor((a * STEP * r) / 10), c, 72) > 0.5 ? 7 : 0); };
const spot = (i, x) => mod(i + 12 + (x + 12.5) / 24, BAYS), isOld = (i, x, y) => y <= kept(spot(i, x), y < DECK ? 88 : 85);
const wall = (old, lv) => (old ? `lime:${q(lv - 0.75)}` : `stone:${q(lv + 0.1)}`), trim = (old, lv) => (old ? `lime:${q(lv - 0.55)}` : `cream:${q(lv)}`);
const block = (u, y, old) => {
  const n = Math.floor(y / 7), a = u + mod(n, 2) * 7;
  if (mod(a, 14) === 0 || mod(y, 7) === 0) return wall(old, 1.75);
  return old && hash(u >> 2, y >> 2, 75) > 0.94 ? "grass:1.5" : wall(old, 2.3 + hash(Math.floor(a / 14), n, 2) * 0.4);
};
const rock = (i, x, y) => block(x + 12 + i * 24, y, isOld(i, x, y));

// アーチの穴。v は床からの高さ、s は丸みの始まる高さ
const arch = (x, v, s) => { const dx = Math.abs(x + 0.5); return v >= 0 && dx < 7 && (v < s || dx * dx + (v - s) ** 2 < 52); };
const row = r => Math.floor((r - 44) / 7), high = r => (r < 44 ? 12 : r < 72 ? 9 + row(r) * 8 : DECK - 1);
const lattice = (x, y) => (mod(x, 5) === 2 || mod(y, 7) === 4 ? "timber:1" : `pane:${x + y > 20 ? 2 : 1.25}`);
const FILL = {
  door: [4, (x, y) => (y === 7 || y === 19 ? iron : x === -1 ? "timber:0.25" : (x === 1 || x === -3) && y > 12 && y < 16 ? "gold:2" : planks(x + 40, y))],
  window: [3, (x, y) => (y < 11 ? planks(x + 40, y) : lattice(x, y))], booth: [5, (x, y) => (y < 12 ? planks(x + 40, y) : lattice(x, y))],
  stair: [9, () => "lime:0.75"], board: [3, (x, y) => `timber:${y > 27 || y < 10 ? 0.75 : 1.5}`], bare: [7, () => "lime:1"],
};

// 柱間 1 つ。x は輪に沿った向き、z は中心からの距離
function bay(i, { kind = KIND[i], seat = SEAT(i), lit = true } = {}) {
  const g = new Grid(-14, 0, 41, 13, 92, 92), S = i * 24 + 12, old = (x, y) => isOld(i, x, y);
  const each = (r0, r1, f) => { for (let r = r0; r <= r1; r++) for (let x = -14; x < 14; x++) if (Math.abs(x + 0.5) < (r + 1) * TAN + 0.5) f(x, r); };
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
  if (kind === "booth") g.box(-7, 12, 83, 6, 13, 90, (_, y) => `timber:${y === 13 ? 2.5 : 1.25}`).box(-5, 14, 86, -1, 14, 88, "cream:3").box(3, 14, 87, 4, 16, 88, "gold:2");
  if (kind === "board") { g.box(-7, 0, 84, 6, 7, 87, (_, y) => `cream:${y === 7 ? 2.75 : 2}`); for (const [x, y, w, h, c] of [[-6, 14, 4, 9, "cream:2.75"], [0, 12, 5, 7, "rope:2"], [0, 21, 4, 5, "cream:3"]]) g.box(x, y, 85, x + w, y + h, 85, (_, b) => (b < y + h - 1 && b > y && mod(b, 2) ? "leather:1.75" : c)).set(x + 2, y + h, 86, "red:3"); }
  const ring = (y0, s, r) => { for (let x = -11; x < 11; x++) for (let v = -2; v < 12; v++) {
    const y = y0 + s + v, dx = Math.abs(x + 0.5), d = Math.hypot(dx, Math.max(0, v)), o = old(x, y);
    if (v < 0 ? dx > 7 : d > 7.3 && d < 10.2) g.set(x, y, r, trim(o, v < 0 ? (v < -1 ? 2 : 2.75) : mod(Math.floor(Math.atan2(v, x + 0.5) * 3.6), 2) ? 2.75 : 2));
    if (v > 0 && dx < 2 && d > 7.3) g.box(x, y, r, x, y, r + 1, trim(o, 2.75));
  } };
  // 軒の飾り。上の縁だけ明るくし、下に歯形を並べる
  const eaves = (y, r) => each(r, r + 2, (x, z) => { const o = old(x, y); if (z === r) g.set(x, y, z, trim(o, 1.75)); if (z < r + 2 && mod(x, 6) < 3) g.set(x, y + 1, z, trim(o, 2.25)); g.box(x, y + 2, z, x, y + 4, z, (_, v) => trim(o, v === y + 4 ? 2.75 : 2)); });
  ring(0, 25, 88); eaves(37, 88);
  const rail = (_, y) => `cream:${mod(y, 2) ? 2.75 : 2}`;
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
    if (lit) g.box(-1, 72, 77, 0, 79, 78, iron).box(-2, 66, 76, 1, 71, 79, (x, y, z) => (y === 66 || y === 71 || ((x === -2 || x === 1) && (z === 76 || z === 79)) ? iron : "glow:1.5"));
  }
  if (seat) for (let n = 0; n < 4; n++) {
    const w = (44 + n * 7) * TAN - 1, a = -w + (AISLE.includes(i) ? 4 : 0), b = w - (AISLE.includes(i + 1) ? 4 : 0), m = Math.floor((b - a + 1) / 6), x0 = Math.round((a + b) / 2 - m * 3 + 0.5);
    for (let k = 0; k < m; k++) if (hash(i, n, k) > 0.1) g.box(x0 + k * 6, 10 + n * 8, 46 + n * 7, x0 + k * 6 + 4, 10 + n * 8, 49 + n * 7, seat);
  }
  // 古い壁に残した蔦
  if (i === 14 || i === 18) for (let x = 3; x < 11; x++) for (let y = 0; y < 38; y++) { const m = x >> 1, n = y >> 1; if (y < 38 * (0.3 + 0.7 * hash(m, i)) && hash(m, n, i) > 0.3) g.box(x, y, 88, x, y, hash(m, n, 9) > 0.6 ? 90 : 89, `grass:${q(0.75 + hash(m, n, 8) * 1.5)}`); }
  return g;
}
// 柱間の境の角柱。壁から出っ張らせて、扇どうしの継ぎ目を隠す。手前では手すりの灯り、奥では回廊の柱と旗竿を持つ
function pier(k, { mast = k % 2 === 0, aisle = AISLE.includes(k) } = {}) {
  const g = new Grid(-6, 0, 41, 5, 116, 92), o = y => isOld(k, -12, y);
  const post = (y0, y1, r, head) => {
    g.box(-3, y0, r - 6, 2, y1, r, (_, y) => wall(o(y), mod(Math.floor(y / 7) + k, 3) ? 2.5 : 2.2));
    for (const [a, b] of [[y0, y0 + 4], [head, head + 2], [y1 - 4, y1]]) g.box(-4, a, r - 6, 3, b, r + 1, (_, y) => trim(o(y), y === b ? 2.75 : 2));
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
// 回廊の端の壁。屋根の形に沿って閉じ、見晴らしの通路へ出る口を開ける。s は手前の側
function flank(k, s) {
  const g = new Grid(-6, DECK, 64, 5, 92, 84);
  for (let r = 67; r < 81; r++) { const top = 87 - (Math.max(0, 82 - r) >> 2) * 2; for (let y = r < 71 ? top - 9 : DECK; y <= top; y++) {
    const v = y - DECK, d = Math.abs(r + 0.5 - 77); if (d < 3 && v < 27 - Math.max(0, d - 1)) continue;
    g.box(s < 0 ? -4 : 0, y, r, s < 0 ? -1 : 3, y, r, y > top - 2 ? "cream:2.75" : d < 4.6 && v < 29 ? "cream:2.5" : rock(k, r - 80, y));
  } }
  return g;
}
// 正門。両脇の塔の間を、舞台まで見通せる広さで開ける。門扉は通り道の壁へ開いておく
const WREATH = ["..g.......g..", ".gg...r...gg.", "gg...rrr...gg", "gg....r....gg", ".gg.......gg.", "..gg.....gg..", "...ggg.ggg...", ".....ggg....."];
const door2 = Math.tan(STEP), gateSeam = (x, z, nx) => nx !== 0 && z < 75 && Math.abs(x) > z * door2 - 1.4;
function gate() {
  const g = new Grid(-28, 0, 41, 27, 92, 92);
  for (let z = 42; z < 91; z++) for (let x = -27; x < 27; x++) {
    const ax = Math.abs(x + 0.5), n = Math.floor(z / 9), u = x + mod(n, 2) * 6; if (ax > (z + 1) * door2 + 0.5) continue;
    if (ax < 13) g.set(x, 0, z, mod(z, 9) === 0 || mod(u, 13) === 0 ? "stone:1.25" : `cream:${q(1.6 + hash(Math.floor(u / 13), n, 6) * 0.5)}`);
    else if (z < 75) { const h = high(Math.hypot(x + 0.5, z + 0.5) * Math.cos(STEP / 2)) + 3; g.box(x, 0, z, x, h, z, (_, y) => (y > h - 2 ? "cream:2.5" : block(z, y, y < 8))); }
  }
  for (const s of [-1, 1]) {
    const a = s < 0 ? -25 : 13, b = { x0: a, x1: a + 11, z0: 75, z1: 87 }, f = side(g, b, "S"), leaf = s < 0 ? -13 : 12;
    g.box(a, 0, 75, a + 11, 57, 87, (x, y, z) => block((z === 75 || z === 87 ? x : z) + 40, y, y < 15));
    for (const [y0, y1, o] of [[0, 5, 1], [37, 41, 1], [54, 58, 2]]) g.box(a - o, y0, 75 - o, a + 11 + o, y1, 87 + o, (_, y) => trim(y < 6, y === y1 ? 2.75 : 2));
    hip(g, b, 59, { out: 2, run: 2, rise: 2, seed: 4 + s }); g.box(a + 5, 66, 80, a + 6, 87, 81, "timber:1.75").box(a + 4, 88, 79, a + 7, 89, 82, "gold:2");
    f.box(a + 2, 28, 2, a + 9, 52, 2, (u, y) => { const e = Math.abs(u - a - 5.5); return y < 32 && e < 32 - y ? null : e > 3 || y > 50 ? "gold:2" : s < 0 ? "red:2" : "sea:2"; }).box(a + 1, 53, 1, a + 10, 53, 3, "gold:1.5"); lantern(f, a + 6, 14);
    g.box(leaf, 1, 62, leaf, 31, 74, (_, y, z) => (y === 8 || y === 22 ? iron : planks(z, y)));
  }
  for (let x = -13; x < 13; x++) for (let y = 24; y < 52; y++) {
    const d = Math.hypot(x + 0.5, y - 24), key = d < 16.5; if (d < 13) continue;
    g.box(x, y, 78, x, y, key || y > 48 ? 86 : 85, key ? trim(false, mod(Math.floor(Math.atan2(y - 24, x + 0.5) * 4), 2) ? 2.75 : 2) : y > 48 ? trim(false, y === 51 ? 2.75 : 2) : block(x + 40, y, false));
  }
  // 月桂の輪の紋
  g.box(-9, 43, 83, 8, 54, 87, (x, y) => (x === -9 || x === 8 || y === 43 || y === 54 ? "cream:2.75" : "timber:1"));
  WREATH.forEach((r, j) => [...r].forEach((c, k) => c !== "." && g.set(-7 + k, 52 - j, 88, c === "g" ? "gold:2" : "red:2.5"))); return g;
}
// 砂の床。縁に水切りの石を回す
function sand() {
  const g = new Grid(-44, 0, -44, 43, 1, 43);
  for (let z = -44; z < 44; z++) for (let x = -44; x < 44; x++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < 44) g.set(x, 0, z, d > 39 ? `cream:${q(1.6 + hash(Math.floor((Math.atan2(z, x) + 4) * 5), 3) * 0.5)}` : `rope:${q(1.75 + (hash(x >> 3, z >> 2, 6) > 0.7 ? 0.25 : 0))}`); }
  return g;
}
// 舞台。石の台に板を張り、奥に幕を吊る。前の縁に足元の灯り
function stage() {
  const g = new Grid(-34, 0, -36, 33, 66, 2);
  g.box(-27, 0, -33, 26, 7, -9, (x, y, z) => block((z === -9 ? x : z) + 60, y, false)).box(-28, 8, -34, 27, 8, -8, (x, _, z) => (z === -8 || x === -28 || x === 27 ? "timber:2.25" : mod(z, 5) === 0 ? "timber:0.75" : `deck:${q(1.5 + hash(Math.floor(z / 5), (x + 30) >> 4) * 0.9)}`));
  for (let n = 0; n < 3; n++) g.box(-10, 0, -8 + n * 2, 9, 6 - n * 2, -7 + n * 2, (_, y) => `cream:${y === 6 - n * 2 ? 2.75 : 1.75}`);
  for (const x of [-30, 27]) g.box(x, 0, -33, x + 2, 60, -31, (_, y) => (mod(y, 20) < 2 ? "rope:1.5" : "timber:1.75")).box(x, 61, -33, x + 2, 63, -31, "gold:2");
  g.box(-31, 55, -33, 30, 57, -31, (_, y) => `timber:${y === 57 ? 2.25 : 1.5}`).box(-17, 10, -32, 16, 54, -32, "cream:2.5");
  for (const x of [-23, -13, 11, 21]) g.box(x, 9, -10, x + 2, 12, -9, (_, y) => (y === 9 ? iron : y === 12 ? "gold:1.5" : "glow:1.5"));
  // 左右の幕は、ひだを付けて絞る
  for (const s of [-1, 1]) for (let y = 9; y < 55; y++) { const w = Math.round(y > 24 ? 6 + ((y - 24) / 30) * 7 : 6 + ((24 - y) / 15) * 3); for (let k = 0; k < w; k++) { const x = s < 0 ? -27 + k : 26 - k; g.box(x, y, -31, x, y, mod(k, 4) < 2 ? -29 : -30, y > 22 && y < 26 ? "gold:2" : `red:${mod(k, 4) < 2 ? 2 : 1.25}`); } }
  for (let x = -27; x < 27; x++) { const e = Math.round(3 * Math.sin(((mod(x + 27, 18) + 0.5) / 18) * Math.PI)); g.box(x, 50 - e, -28, x, 56, -28, (_, y) => (y < 52 - e ? "gold:2" : `red:${mod(x, 6) < 2 ? 1.5 : 2}`)); }
  return g;
}
// 日除けの帆布。回廊の軒から内へ張り、内側の帆桁を縄で吊る（古代の円形闘技場の天幕の張り方）。縁の色は席の区分け
function sail(c) {
  const g = new Grid(-12, 56, 44, 11, 92, 86), y = r => { const t = (67 - r) / 19; return Math.round(75 - t * 8 - Math.sin(t * Math.PI) * 2.5); }, y0 = y(48), up = r => Math.round(y0 + 3 + ((r - 48) / 35) * (85 - y0));
  for (let r = 48; r < 68; r++) for (let x = -12; x < 12; x++) { const e = r * TAN - 1 - Math.abs(x + 0.5); if (e > 0) g.box(x, y(r), r, x, Math.max(y(r), y(Math.min(67, r + 1)) - 1), r, e < 1.6 ? c : `cream:${mod(Math.floor((x + 20) / 4), 2) ? 2.75 : 2.25}`); }
  g.box(-6, y0 - 3, 47, 5, y0, 47, (x, v) => (v === y0 - 3 && mod(x, 4) > 1 ? null : c)).box(-7, y0 + 1, 47, 6, y0 + 2, 48, "timber:1.75");
  for (let r = 48; r < 84; r++) g.box(0, up(r), r, 0, Math.max(up(r), up(r + 1) - 1), r, "rope:1.5");
  return g;
}
// 旗。どれも同じ風に流す。tail は先の割れた形
function flag(c, n, tail) {
  const g = new Grid(0, -14, -1, n + 1, 3, 1);
  for (let i = 0; i < n; i++) { const d = -Math.round(Math.sin(i / 3) * 1.3), h = tail ? 10 : Math.max(1, Math.round(11 * (1 - i / n))), y = tail ? 0 : (11 - h) >> 1; for (let k = 0; k < h; k++) if (!(tail && i > n - 6 && Math.abs(k - 4.5) < i - n + 6)) g.set(i + 1, d - y - k, 0, i < 2 ? "gold:2" : tail && (k === 4 || k === 5) ? "cream:3" : c); }
  return g;
}
// 輪に並べる物。at は向き（柱間の数）。同じ高さの面がちらつかないよう、隣どうしを 0.05 ずつずらす
function circle() {
  const list = [], put = (at, grid, y = 0, hide) => list.push({ at, part: [grid, 0, y, 0, at * STEP, hide] });
  for (let i = 1; i < 23; i++) { put(i + 0.5, bay(i), (i & 1) * 0.05, seam); if (SAIL.includes(i)) put(i + 0.5, sail(SEAT(i))); }
  for (let k = 2; k < 23; k++) { put(k, pier(k), 0.1); if (k > 3 && k < 21 && k % 2 === 0) { const [x, z] = polar(85, k); list.push({ at: k, part: [flag(SEAT(k === 20 ? 19 : k) ?? "red:2", 17 + (k % 3) * 2, k % 4 === 0), x, 111, z, 0.12 - hash(k, 7) * 0.3] }); } }
  put(4, flank(4, -1), 0.15); put(20, flank(20, 1), 0.15); return list;
}
// 灯り。回廊の吊り灯り、手すりの灯り。[向き, [x, y, z, 床の高さ]]
const lights = () => [...Array.from({ length: 16 }, (_, i) => [i + 4.5, 78, 68]), ...[2, 3, 21, 22].map(k => [k, 87, 55])].map(([k, r, y]) => { const [x, z] = polar(r, k); return [k, [x, y, z, DECK]]; });
const small = { size: 46, pool: 11 }, foot = [[-22, 11, -8, 9], [-12, 11, -8, 9], [12, 11, -8, 9], [22, 11, -8, 9]];

// 修復後の円形闘技場。町の見本では、廃墟（arena）の代わりにそのまま置ける
export function restored() {
  const out = bake([[gate(), 0, 0.03, 0, 0, gateSeam], [sand()], [stage()], [flag("red:2", 24, true), -19, 86, 81, 0.05], [flag("sea:2", 24, true), 19, 86, 81, -0.1], ...circle().map(e => e.part)]);
  out.add(halos([...lights().map(e => e[1]), ...foot], small), halos([[-19, 18, 91, 0], [19, 18, 91, 0]], { size: 60, pool: 36 })); return out;
}

// 足場 1 区切り。丸太を縄で結び、板を 28 ごとに渡す（extras.js の rising と同じ組み方）
function staging(h, last) {
  const g = new Grid(-14, 0, 91, 14, h + 14, 103), pole = (x, r, y1) => g.box(x, 0, r, x + 1, y1, r + 1, (_, y) => (mod(y, 28) < 3 ? "rope:1.5" : "timber:2"));
  for (const x of last ? [-13, 12] : [-13]) { pole(x, 93, h + 6); pole(x, 100, h + 12); }
  for (let y = 28; y <= h; y += 28) g.box(-13, y, 94, 13, y, 99, (x, _, r) => (r === 97 ? "timber:0.75" : `deck:${q(1.6 + hash((x + 20) >> 4, y, r > 97 ? 1 : 0) * 1.1)}`)).box(-13, y + 11, 101, 13, y + 11, 101, "timber:1.5");
  if (last) for (let y = 0; y < 38; y++) { const r = 102 - (y >> 5); g.set(-4, y, r, "timber:2.5").set(4, y, r, "timber:2.5"); if (mod(y, 5) === 4) g.box(-3, y, r, 3, y, r, "timber:1.5"); }
  return g;
}
// 起重機。踏み車で縄を巻き、石を吊り上げる
function crane() {
  const g = new Grid(-36, 0, -10, 56, 96, 10), beam = (x0, y0, x1, y1, z, w, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) { const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n); g.box(x, y, z, x + w, y + w, z + w, c); } };
  for (const z of [-9, 7]) { g.box(-33, 0, z, 24, 2, z + 2, "timber:1.25"); beam(-26, 3, -15, 18, z, 2, "timber:1.75"); beam(-4, 3, -15, 18, z, 2, "timber:1.75"); }
  for (let x = -32; x < 4; x++) for (let y = 2; y < 38; y++) { const dx = x + 14, dy = y - 19.5, d = Math.hypot(dx, dy), a = mod(Math.atan2(dy, dx), Math.PI / 4); if (d > 13.5 && d < 16) for (const z of [-5, 4]) g.set(x, y, z, "timber:2.25"); else if (d > 12 && d <= 13.5) g.box(x, y, -5, x, y, 4, `deck:${mod(Math.floor(Math.atan2(dy, dx) * 8), 2) ? 2.25 : 1.25}`); else if (d <= 12 && Math.min(a, Math.PI / 4 - a) * d < 1) for (const z of [-5, 4]) g.set(x, y, z, "timber:1.5"); }
  g.box(-15, 18, -9, -13, 20, 9, "timber:0.75"); for (const z of [-4, 2]) beam(2, 3, 42, 84, z, 2, "timber:2"); for (const [x, y] of [[12, 23], [22, 43], [32, 64]]) g.box(x, y, -4, x + 2, y + 2, 4, "rope:1.5");
  beam(-14, 22, 43, 87, 0, 0, "rope:1.5"); g.box(44, 57, 0, 44, 86, 0, "rope:1.5").box(39, 46, -5, 49, 55, 4, (x, y) => (x === 44 || y === 55 ? "stone:2" : "stone:2.75")); return g;
}
// 修復の途中。左の奥は仕上がり、右は足場を組んで積んでいる所、左の手前はまだ残った壁のまま
function works() {
  const phase = i => (i > 14 && i < 20 ? 2 : i < 15 ? 1 : 0), more = i => (phase(i) ? (i < 5 ? 14 : 21) : 0), parts = [[sand()], [crane(), -8, 1, 6]];
  for (let i = 1; i < 23; i++) {
    const n = phase(i), g = n > 1 ? bay(i) : bay(i, { kind: "bare", seat: null, lit: false }), t = x => Math.min(81, kept(spot(i, x), 88) + more(i));
    if (n < 2) g.cut(-14, 0, 41, 13, 92, 92, (x, y, r) => (r > 79 ? y > t(x) : r > 71 ? y > Math.min(DECK - 1, t(x)) : !n && y > high(r) - (hash(i, row(r), 76) > 0.5 ? 6 : 0)));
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
  return bake(parts);
}

// 催しの日だけ舞台のまわりに置く物。演台、見せる品（船の模型）、長椅子、通り道の敷物
function fair() {
  const stand = new Grid(-5, 0, -4, 4, 18, 4), ship = new Grid(-11, 0, -7, 10, 32, 6), bench = new Grid(-13, 0, -3, 12, 9, 2);
  stand.box(-3, 0, -2, 2, 1, 1, "timber:1").box(-1, 2, -1, 0, 13, 0, "timber:1.5").box(-4, 14, -3, 3, 15, 2, "timber:2.25").box(-3, 16, -2, 2, 16, 1, "cream:3");
  ship.box(-9, 0, -6, 8, 10, 5, (x, y, z) => (y === 10 ? "sea:2.5" : y < 2 ? "gold:2" : `sea:${mod(x + z, 4) < 2 ? 1.75 : 1.25}`)); for (let x = -9; x < 9; x++) { const w = Math.round(3.4 * (1 - Math.abs((x + 0.5) / 10) ** 3)); if (w > 0) ship.box(x, 12, -w, x, 15 + (Math.abs(x + 0.5) > 7 ? 1 : 0), w - 1, (_, y) => (y > 14 ? "timber:2.5" : "timber:1.25")); }
  ship.box(-2, 11, -1, 1, 11, 0, "timber:0.75").box(-1, 16, 0, -1, 30, 0, "timber:1.5"); for (let i = 0; i < 8; i++) { ship.box(i, 17, 0, i, 28 - i, 0, "cream:3"); if (i < 5) ship.box(-3 - i, 17, 0, -3 - i, 24 - i, 0, "red:2"); }
  bench.box(-13, 7, -3, 12, 8, 2, (_, y, z) => `timber:${y === 8 ? (z === -1 ? 1.25 : 2.25) : 1}`); for (const x of [-11, 9]) bench.box(x, 0, -2, x + 1, 6, 1, "timber:1");
  return bake([[stand, -17, 9, -16], [ship, 15, 9, -19], [bench, -20, 1, 13, 0.06], [bench, 20, 1, 13, -0.06], [rug(8, 21, "red"), 0, 1, 20]]);
}

export const yards = ({ yard, post, rows, put }) => {
  // 舞台と客席の住人。act は、立ち姿のあとで上書きする身ぶり
  const folk = (g, to, spec, [x, y, z, ry], seed, act) => { const a = build(spec), w = new THREE.Group(); a.root.traverse(o => { o.frustumCulled = false; }); w.add(a.root); put(to, w, x, y, z, ry); g.ticks.push(t => { pose(a, "idle", t, seed); act(a.nodes); }); };
  const sit = n => { n.hips.position.y = 2.5; for (const s of "LR") { n["leg" + s].rotation.x = -1.45; n["shin" + s].rotation.x = 1.4; } n.skirt.rotation.x = -1.35; };
  const lawn = [..."gppppppppg"].map((c, y) => (y && y < 9 ? "gg" + "p".repeat(9) + "gg" : "g".repeat(13))).slice(0, 9).concat(Array(3).fill("gggggpppggggg"));
  return {
    arenaFull: ["円形闘技場（修復後）", () => yard(lawn, g => { put(g, restored(), 0, 0, -23); post(g, -48, 96); post(g, 48, 96); }, { wide: 270, tall: 212, ty: 54, el: 0.42, fov: 18, people: [[-15, 92, 0.5], [17, 100, -0.5], [-74, 92, 2.6], [30, 90, -1.2]] })],
    // 見る側の柱間は、部屋の手前の壁と同じに隠す
    arenaStage: ["闘技場の催し", () => { const walls = []; return yard(rows("p", 9, 9), g => {
      const to = put(g, new THREE.Group(), 0, -0.9, 20), all = circle(), lamps = lights(), of = k => (k < 12 ? Math.floor(k / 2) : Math.ceil(k / 2) - 1), near = (o, k) => { to.add(o); walls.push({ o, n: polar(-0.3, k) }); };
      for (let j = 0; j < 12; j++) { const o = bake(all.filter(e => of(e.at) === j).map(e => e.part.slice(0, 5))); const p = lamps.filter(e => of(e[0]) === j).map(e => e[1]); if (p.length) o.add(halos(p, small)); near(o, j * 2 + 1); }
      near(bake([[gate(), 0, 0.03]]), 0); to.add(bake([[sand()], [stage()]]), fair(), halos(foot, small));
      put(to, label(["発表会"], 30, 12, { bg: "#ebe3d3", size: 108 }), -0.5, 38, -30.8); put(to, label(["見本の工房"], 26, 6, { bg: "#ebe3d3", ink: "#7d3038", size: 52 }), -0.5, 28, -30.8);
      // 催しの日の三角旗。回廊の柱の間と、舞台の上
      const short = bunting(17, 4), flags = []; for (let i = 5; i < 19; i++) { const [x, z] = polar(70, i + 0.5), a = (i + 0.5) * STEP; flags.push([short, x - Math.cos(a) * 8.5, 74, z + Math.sin(a) * 8.5, a]); } to.add(bake([...flags, [bunting(116, 9), -58, 82, -36]]));
      folk(g, to, { species: "dog", outfit: "smith", dye: "sea", hat: "none", hair: "tail", hairColor: "chestnut", skin: "olive", eye: "leather" }, [-4, 9, -17, 0.15], 1, n => { n.armL.rotation.set(-0.5, 0, 1.2); n.foreL.rotation.set(-0.2, 0, 0.2); n.armR.rotation.set(-0.6, 0, -0.1); n.foreR.rotation.x = -0.9; });
      for (const [k, r, y, seed, spec] of [[8.5, 54, 19, 2, { species: "human", outfit: "deckhand", dye: "green", hat: "straw", hair: "bob", hairColor: "flax", skin: "tan", eye: "sea" }], [15.4, 47, 11, 3, { species: "elf", outfit: "smith", dye: "plum", hat: "none", hair: "long", hairColor: "tide", skin: "deep", eye: "green" }]]) { const [x, z] = polar(r, k); folk(g, to, spec, [x, y, z, k * STEP + Math.PI], seed, n => { sit(n); if (spec.outfit === "deckhand") n.skirt.visible = false; }); }
      post(g, -27, 47); post(g, 27, 47);
      // 夜の舞台を照らす 1 灯。部屋の灯りと同じ作り
      const p = new THREE.PointLight("#ffb45e", 0, 330, 1.1); p.position.set(0, 46, 4); p.userData.time = l => { p.intensity = l.lamp * 110; }; to.add(p);
    }, { wide: 175, tall: 126, ty: 40, el: 0.3, fov: 26, walls, people: [[-31, 24, 2.3], [31, 22, -2.2]] }); }],
    // 三角形を 25 万までに抑えるため、廃墟と途中だけを並べる。修復後は arenaFull で見る
    arenaSteps: ["修復の進み", () => yard(rows("p", 19, 9), g => { put(g, solidify(ruin()), -106, 0, -8); put(g, works(), 106, 0, -8); const m = materials(); put(g, bake([[m, 40, 0, 88, 0.12], [m, 186, 0, 86, -0.2]]), 0, 0, 0); }, { wide: 440, tall: 230, ty: 36, el: 0.5, fov: 18, people: [[-84, 94, 2.8], [78, 92, 2.6], [146, 97, -2.6]] })],
  };
};
