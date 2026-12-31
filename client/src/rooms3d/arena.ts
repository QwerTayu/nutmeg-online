import { WORLD_SCALE } from "@nutmeg/shared";
import { type Cull, Grid, hash } from "../voxel/grid";
import { hip, iron, mod, planks, q } from "../voxel/kit";
import * as F from "./furniture";
import { type RoomPlan, type Spot, doorway, loose } from "./rooms";

// 見本（PR #11 の amphitheater.js、通常の日）を写したもの。南が門、北が舞台。
const T = WORLD_SCALE.voxelsPerTile;
const W = 21, D = 21, O = 10.5 * T, CX = Math.round(O), RF = 4.6 * T, RISE = 8, N = 4, RT = RF + N * T, IN = RT + 3, OUT = IN + 16, TOP = 96, LIP = N * RISE + 10;
// 舞台の奥の壁（BACK）は、舞台のマスより 8 奥に建てる。付け柱（7 出る）を、歩けない W のマスに収めるため
const DECK = { x0: 7 * T, x1: 14 * T, z0: 3 * T, z1: 6 * T, h: 10 }, BACK = DECK.z0 - 8, GATE = [9 * T, 12 * T] as const;
// 手すりと外の壁と客席は、32 の平らな柱間を輪に並べる（arena.js の外の姿と同じ作り方）。丸い面をそのまま積むと、1 マスごとの段が縦の筋に見えるため
const BAYS = 32, STEP = (Math.PI * 2) / BAYS, TAN = Math.tan(STEP / 2), bayAngle = (i: number) => -Math.PI + (i + 0.5) * STEP;
// 客席を上る通路は、柱間の真ん中に通す。西と東に 2 本ずつ
const AISLE_BAYS = [7, 12, 19, 24], AISLE = [bayAngle(19), bayAngle(24)] as const;
// 東の外壁の一角は、まだ直している途中。足場を組み、上の段が欠けている
const REPAIR = [1.6, 2.05] as const, GAP = [1.7, 1.95] as const, fixed = (a: number) => a >= REPAIR[0] && a < REPAIR[1];
const dist = (x: number, z: number) => Math.hypot(x + 0.5 - O, z + 0.5 - O);
const ang = (x: number, z: number) => Math.atan2(x + 0.5 - O, z + 0.5 - O); // 南が 0、東が正、北が ±π
const inDeck = (x: number, z: number) => x >= DECK.x0 && x < DECK.x1 && z >= DECK.z0 && z < DECK.z1;
const inGate = (x: number, z: number) => x >= GATE[0] && x < GATE[1] && z > O;
// 廃墟に残っていた石灰岩（old）と、修復で積んだ砂岩と生成りの縁。arena.js と同じ塗り分け
const rock = (old: boolean, lv: number) => (old ? `lime:${q(lv - 0.75)}` : `stone:${q(lv + 0.1)}`), trim = (old: boolean, lv: number) => (old ? `lime:${q(lv - 0.55)}` : `cream:${q(lv)}`);
// 切石。古い面には、修復で差し替えた新しい石が 1 割ほど混じる
const ashlar = (u: number, y: number, old: boolean, seed = 0) => {
  const n = Math.floor(y / 7), a = Math.floor(u) + mod(n, 2) * 7, b = Math.floor(a / 14);
  if (mod(a, 14) === 0 || mod(y, 7) === 0) return rock(old, 1.75);
  if (old && hash(b, n, 81 + seed) > 0.9) return `stone:${q(2.35 + hash(b, n, 82) * 0.3)}`;
  return old && hash(Math.floor(u) >> 2, y >> 2, 75 + seed) > 0.95 ? "grass:1.5" : rock(old, 2.3 + hash(b, n, 2 + seed) * 0.4);
};
const pave = (x: number, z: number) => (mod(x, 23) === 0 || mod(z, 23) === 0 ? "lime:1.25" : `lime:${q(2 + hash(x >> 3, z >> 3, 31) * 0.5)}`);
// 席の区分けの色。下の 2 段は布の座布団、上の 2 段は板の腰掛け
const SECTION = ["red", "sea", "green"];
const section = (a: number) => SECTION[Math.abs(a) < AISLE[0] ? 0 : Math.abs(a) < AISLE[1] ? 1 : 2]!;

const below: Cull = (_, __, ___, ny) => ny < 0;
const north: Cull = (_, z, __, ny, nz) => ny < 0 || (nz < 0 && z < BACK - 6);
// 柱間の内側の継ぎ目を落とす。隣の組を消したときに見える切り口は残す。
const seam = (side = 0): Cull => (x, z, nx, ny) =>
  ny < 0 || (x * nx > 0 && Math.abs(x) > z * TAN - 1.2 && (!side || x * side > 0));

// 砂の床。縁に縁石と水を流す溝（46 ごとに鉄の格子）、真ん中に八方の星の敷石。
// 砂は中心から輪にならして 6 おきに筋を立てる。門から舞台への道と、人の溜まる所は踏まれて筋が消え、足跡がくぼむ
const PATH = 15;
function floor(): Grid {
  const r = Math.ceil(RF + 2), g = new Grid(CX - r, -2, CX - r, CX + r, 0, D * T - 1);
  for (let z = CX - r; z < D * T; z++) for (let x = CX - r; x <= CX + r; x++) {
    if (inDeck(x, z)) continue;
    const d = dist(x, z), a = ang(x, z), s = (a + Math.PI) * (RF - 4);
    if (d >= RF + 2) {
      // 外の壁より外は、町へ出る扉の 1 マスだけ敷く
      if (inGate(x, z) && (z < (D - 1) * T || (x >= 10 * T && x < 11 * T))) g.set(x, -1, z, gatePave(x, z, d)).set(x, -2, z, "lime:1");
      // 舞台のすぐ前の 1 列は、斜めの客席との間が 1 ボクセルより細く空くので、下に石を敷く
      else if (z === DECK.z1 && x >= DECK.x0 && x < DECK.x1) g.set(x, -1, z, "lime:1.5").set(x, -2, z, "lime:1");
      continue;
    }
    g.set(x, -2, z, "lime:1");
    if (d >= RF - 4) { g.set(x, -1, z, "lime:1.5"); continue; } // 客席の下
    if (d >= RF - 6) { // 溝。1 段低い
      const grate = mod(s, 46) < 5;
      g.set(x, -2, z, grate ? "slate:1" : `lime:${q(1.25 + hash(Math.floor(s / 9), 3) * 0.25)}`);
      if (grate && mod(x + z, 2)) g.set(x, -1, z, "slate:1.75");
      continue;
    }
    if (d >= RF - 8) { const j = mod(s, 11) < 1; g.set(x, -1, z, "cream:1.5").set(x, 0, z, j ? "cream:1.75" : `cream:${q(2.25 + hash(Math.floor(s / 11), 4) * 0.5)}`); continue; } // 縁石
    if (d < 31) {
      const c = d > 27 ? (d > 30 ? "cream:2.5" : `sea:${q(1.5 + hash(Math.floor((a + 4) * 9), 4) * 0.5)}`) : d < 4 ? "red:1.75" : d < 6 + 19 * Math.abs(Math.cos(a * 4)) ** 3 ? (mod(Math.floor((a * 8) / Math.PI + 16), 2) ? "cream:2.75" : "gold:1.75") : `rope:${q(2.25 + hash(x >> 2, z >> 2, 5) * 0.25)}`;
      g.set(x, -1, z, c); continue;
    }
    const worn = Math.abs(x + 0.5 - O) < PATH || d < 36 || hash(x >> 4, z >> 4, 12) > 0.8;
    const sandC = `rope:${q(1.75 + (hash(x >> 4, z >> 4, 6) > 0.7 ? 0.25 : 0) - (hash(x >> 5, z >> 5, 8) > 0.75 ? 0.25 : 0) - (worn ? 0.25 : 0))}`;
    // 熊手の筋は、盛り上げると段の縁の四角形が増える（筋 1 本で 3 千ほど）。色だけの溝にする
    if (!worn && mod(Math.floor(d), 6) === 0) { g.set(x, -1, z, "rope:1"); continue; }
    // 足跡。2×3 のくぼみを、踏まれた所にまばらに残す
    const print = worn && d > 36 && hash(x >> 2, Math.floor(z / 5), 15) > 0.8 && mod(x, 4) > 0 && mod(x, 4) < 3 && mod(z, 5) > 0 && mod(z, 5) < 4;
    if (print) g.set(x, -2, z, "rope:1.25"); else g.set(x, -1, z, sandC);
  }
  return g;
}
// 門の通路の敷石。真ん中は踏まれて明るく、砂の床の側は砂が吹き込み、ところどころ新しい石に替えてある
function gatePave(x: number, z: number, d: number) {
  const tx = Math.floor((x + 11) / 23), tz = Math.floor(z / 23), sand = d - RF - hash(x >> 1, z >> 1, 17) * 14;
  if (sand < 6) return `rope:${sand < 0 ? 1.75 : 2}`;
  if (mod(x + 11, 23) === 0 || mod(z, 23) === 0) return "lime:1.25";
  const fresh = hash(tx, tz, 18) > 0.8, mid = Math.abs(x + 0.5 - O) < 14;
  return fresh ? `stone:${q(2.4 + hash(tx, tz, 19) * 0.3)}` : `lime:${q(1.9 + hash(x >> 3, z >> 3, 31) * 0.4 + (mid ? 0.25 : 0))}`;
}
// 舞台。石の台に板を張る。前に 2 段の石段と、足元の灯り
function deck(): Grid {
  const g = new Grid(DECK.x0, -1, BACK + 1, DECK.x1 - 1, DECK.h + 3, DECK.z1 + 10);
  for (let z = BACK + 1; z < DECK.z1; z++) for (let x = DECK.x0; x < DECK.x1; x++) {
    const front = z >= DECK.z1 - 3, plank = front ? "timber:2.25" : mod(z, 5) === 0 ? "timber:0.75" : `deck:${q(1.5 + hash(Math.floor(z / 5), (x + 30) >> 4) * 0.9)}`;
    // 前の面には、柱間ごとに暗い壁龕を彫る（舞台の下の物入れ）
    const niche = z === DECK.z1 - 1 && mod(x - CX + 15, 30) > 21 && Math.abs(x - CX) > 26;
    g.box(x, -1, z, x, DECK.h - 1, z, (_, y) => (y === DECK.h - 1 ? plank : y === DECK.h - 2 && front ? "timber:1" : niche && y > 0 && y < 6 ? null : ashlar(z === DECK.z1 - 1 ? x : z, y + 20, false, 3)));
    if (niche) g.box(x, 0, z - 1, x, 5, z - 1, "slate:0.75");
  }
  for (const [z0, z1, h] of [[DECK.z1, DECK.z1 + 4, 7], [DECK.z1 + 5, DECK.z1 + 10, 4]] as const) g.box(CX - 24, 0, z0, CX + 23, h - 1, z1, (x, y, z) => (y === h - 1 ? (z < z0 + 2 ? "cream:2.75" : `cream:${q(2 + hash(x >> 3, z, 9) * 0.25)}`) : ashlar(z, y, false, 5)));
  for (const [dx, dz, c] of [[-46, 22, "red:2"], [0, 30, "gold:2"], [44, 18, "sea:2"], [-18, 44, "cream:2.75"], [22, 46, "cream:2.75"], [-60, 48, "green:2"]] as const) { const x = CX + dx, z = DECK.z0 + dz; g.box(x - 3, DECK.h - 1, z, x + 3, DECK.h - 1, z, c).box(x, DECK.h - 1, z - 3, x, DECK.h - 1, z + 3, c); }
  for (const dx of [-70, -38, 38, 70]) { const x = CX + dx; g.box(x - 2, DECK.h, DECK.z1 - 6, x + 1, DECK.h, DECK.z1 - 3, iron).box(x - 1, DECK.h + 1, DECK.z1 - 5, x, DECK.h + 2, DECK.z1 - 4, "glow:1.75"); }
  return g;
}
const spread = (x: number, z: number) => Math.abs(x + 0.5) < (z + 1) * TAN + 0.5;
// 柱間の格子のマスの中心を、部屋の座標へ
const world = (a: number, x: number, z: number): Spot => [O + (x + 0.5) * Math.cos(a) + (z + 0.5) * Math.sin(a), O - (x + 0.5) * Math.sin(a) + (z + 0.5) * Math.cos(a)];

// 客席。段 k の前の面は、柱間の中心から TIER(k) の距離にある平らな面。zr[k]! はその面のすぐ後ろの格子の行
// 4 段目だけ 1 内側に寄せ、輪の角でもマスの中央に段が届くようにする。
const TIER = (k: number) => RF + (k - 1) * T - (k === N ? 1 : 0);
const tierAt = (r: number) => r >= TIER(N) ? N : Math.floor((r - RF) / T) + 1;
const zr = [0, 1, 2, 3, 4].map(k => Math.ceil(TIER(k) - 0.5));
// 柱間ごとの席の割り振り。座布団（下の 2 段）は柱間の真ん中に 1 枚、板の腰掛け（上の 2 段）は柱間いっぱい
const cushion = (i: number, k: number) => {
  const h = hash(i, k, 61), cw = Math.min(9, Math.floor(TIER(k) * TAN) - 2);
  return { cw, dx: Math.round((hash(i, k, 62) - 0.5) * 2.4), dz: hash(i, k, 63) > 0.6 ? 1 : 0, gone: h < 0.1, stack: h > 0.9, stray: hash(i, k, 64) < 0.07, lv: q(1.5 + (hash(i, k, 65) - 0.5) * 0.5) };
};
// 柱間に 1 つずつ置く忘れ物と水がめ。種類・段・位置は hash で決める
const LEFT = ["jar", "jar", "hat", "bag", "cloth", "jar", null, "cloth", "bag", null];
function leftover(g: Grid, i: number, keep: (x: number, z: number) => boolean) {
  if (AISLE_BAYS.includes(i)) return;
  const kind = LEFT[Math.floor(hash(i, 70) * LEFT.length)], k = 1 + Math.floor(hash(i, 71) * N), h = k * RISE, x = Math.round((hash(i, 72) - 0.5) * 12);
  if (!kind || (kind === "cloth" && k < 3) || (kind === "hat" && cushion(i, k).gone)) return;
  const z = zr[k]!;
  if (!([[x - 9, z], [x + 9, z], [x - 9, z + 20], [x + 9, z + 20]] as const).every(([a, b]) => keep(a, b))) return;
  if (kind === "jar") { // 水がめ。足を置く側に立てる。素焼きの胴、明るい肩、暗い口、両脇の耳
    const cz = z + 16, R = [1.6, 2.5, 3, 3.2, 3.2, 3, 2.6, 2, 1.5, 1.8];
    R.forEach((rr, y) => { for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (Math.hypot(a, b) < rr) g.set(x + a, h + y, cz + b, y === 9 && Math.hypot(a, b) < 1 ? "leather:0.5" : y === 6 ? "hide:2.25" : `hide:${q(1.5 + (a > 0 ? -0.25 : 0) + (y < 2 ? -0.25 : 0))}`); });
    for (const s of [-1, 1]) g.box(x + s * 3, h + 6, cz, x + s * 3, h + 8, cz, "hide:1.25");
  } else if (kind === "hat") { // 座布団に置いた麦わら帽子
    const cx = x, cz = z + 6, y = h + 2;
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const r = Math.hypot(a, b); if (r < 4.3) g.set(cx + a, y, cz + b, r > 3.3 ? "gold:1.5" : "gold:2"); if (r < 2.4) g.box(cx + a, y + 1, cz + b, cx + a, y + 2, cz + b, (_, yy) => (yy === y + 1 && r > 1.4 ? "red:1.75" : "gold:2.25")); }
  } else if (kind === "bag") { // 革の袋。口を縛って、足元に寝かせる
    const cz = z + 15;
    g.box(x - 3, h, cz - 2, x + 3, h + 3, cz + 2, (a, y, b) => (Math.abs(a - x) === 3 && (y === h + 3 || Math.abs(b - cz) === 2) ? null : y === h + 3 ? "leather:2" : "leather:1.5")).box(x + 4, h + 1, cz - 1, x + 5, h + 2, cz, "leather:1").set(x + 6, h + 1, cz, "rope:1.5");
  } else { // 腰掛けに掛けた敷物。縞を入れ、前の縁から垂らす
    const c = ["red", "plum", "sea"][Math.floor(hash(i, 73) * 3)];
    for (let a = x - 8; a <= x + 8; a++) { const s = mod(a - x + 8, 6) < 2 ? `gold:1.75` : `${c}:${q(1.75 + (a > x ? -0.25 : 0))}`; g.box(a, h + 2, z + 1, a, h + 2, z + 9, s); g.box(a, h - 1, z, a, h + 2, z, s); }
  }
}
function seatBay(i: number): Grid {
  const a = bayAngle(i), Z0 = zr[1]! - 1, Z1 = Math.ceil(RT), X = Math.ceil((Z1 + 1) * TAN + 1), g = new Grid(-X, -1, Z0, X - 1, LIP + 4, Z1);
  const aisle = AISLE_BAYS.includes(i), sect = section(a), olds = [0, 1, 2, 3, 4].map(k => !fixed(a) && hash(i, k, 91) > 0.5);
  // 門の通路の脇は、真っすぐな石の壁（gate()）が受ける。舞台の脇の塔には 2 だけ食い込ませ、斜めの切り口を塔の中に隠す
  const keep = (x: number, z: number) => { const [wx, wz] = world(a, x, z); return !(wz > O && wx >= GATE[0] - 2 && wx < GATE[1] + 2) && wz >= DECK.z1 - (wx < DECK.x0 || wx >= DECK.x1 ? 2 : 0); };
  for (let z = Z0; z <= Z1; z++) for (let x = -X; x < X; x++) {
    const r = z + 0.5;
    if (!spread(x, z) || r >= RT || !keep(x, z)) continue;
    const inAisle = aisle && Math.abs(x + 0.5) < 9;
    // 段の前の縁は 1 出して、下に陰の線を作る。古い段は縁が欠け、根元に草が出る
    const nk = [1, 2, 3, 4].find(k => z === zr[k]! - 1);
    if (nk && !inAisle) {
      const old = olds[nk]!, hk = nk * RISE;
      if (!(old && hash(x >> 1, nk, i + 7) > 0.8)) g.set(x, hk - 1, z, trim(old, mod(x, 9) === 0 ? 2.25 : 2.75));
      if (olds[nk - 1] !== undefined && old && hash(x >> 1, nk, i + 5) > 0.92) g.box(x, hk - RISE, z, x, hk - RISE + (hash(x, nk, i) > 0.5 ? 1 : 0), z, `grass:${hash(x, i) > 0.5 ? 2.25 : 1.75}`);
    }
    if (r < RF) continue;
    const k = tierAt(r), f = r - TIER(k), h = k * RISE, old = olds[k]!, front = z === zr[k]!;
    // マスの中央に上段が来るよう、通路の踏み板を段ごとに調整する。
    const step = k === N ? 5 : k === 1 ? 8 : 10;
    const top = inAisle && f < step ? h - 4 : h;
    const block = mod(x + 40 + (k % 2) * 7, 14), b = Math.floor((x + 40 + (k % 2) * 7) / 14);
    for (let y = -1; y < top; y++) {
      let c;
      if (y === top - 1) {
        if (inAisle) c = f < 2 || (f >= step && f < step + 2) ? "cream:2.75" : Math.abs(x + 0.5) > 7.5 ? "cream:1.75" : `cream:${q(2.1 + hash(z >> 2, k, i) * 0.3)}`;
        else if (f < 2) c = old && front && hash(x >> 1, k, i + 9) > 0.86 ? null : trim(old, 2.5);
        else c = mod(x + 6, 12) === 0 || Math.abs(f - 11.5) < 0.5 ? rock(old, 1.9) : rock(old, 2.2 + hash(Math.floor((x + 6) / 12), k * 2 + (f < 11.5 ? 0 : 1), i) * 0.35);
      } else if (front && !inAisle && y >= (k - 1) * RISE) {
        // 段の前の面。目地は 1 奥へ下げ、古い面には新しい石の継ぎ当てが混じる
        if (block === 0 && y < h - 1) continue;
        c = old && hash(b, k, i + 11) > 0.8 ? `stone:${q(2.4 + hash(b, k, i) * 0.3)}` : rock(old, 2.25 + hash(b, k, i + 3) * 0.4);
      } else c = ashlar(inAisle ? z : x + i * 40, y + 3, old, k);
      if (c) g.set(x, y, z, c);
    }
    if (inAisle || f < 2 || f >= 10) continue;
    if (k <= 2) { // 座布団。下は暗く上は明るく、縁を 1 段落とし、上の角を丸める
      const s = cushion(i, k), xl = s.dx - s.cw, xr = s.dx + s.cw - 1, f0 = 2 + s.dz, f1 = 8 + s.dz;
      if (s.gone) continue;
      if (x < xl || x > xr || f < f0 || f >= f1 + 1) continue;
      const col = s.stray ? SECTION[(SECTION.indexOf(sect) + 1) % 3]! : sect, edge = x === xl || x === xr || f < f0 + 1 || f >= f1, corner = (x === xl || x === xr) && (f < f0 + 1 || f >= f1);
      g.set(x, h, z, `${col}:${q(s.lv - 0.25)}`);
      if (!corner) g.set(x, h + 1, z, edge ? `${col}:${s.lv}` : x === s.dx && Math.abs(f - (f0 + f1) / 2) < 0.6 ? `${col}:${q(s.lv - 0.25)}` : `${col}:${q(s.lv + 0.5)}`);
      if (s.stack && x > xl + 1 && x < xr - 1 && f >= f0 + 1 && f < f1) g.set(x, h + 2, z, `${SECTION[(SECTION.indexOf(col) + 2) % 3]!}:${x === xl + 2 || x === xr - 2 ? 1.75 : 2.25}`);
    } else { // 板の腰掛け。12 ごとに脚、板は 2 枚で、16 ごとに継ぎ目。古い腰掛けは板が抜け、新しい板は色が明るい
      const back = f >= 6, seg = Math.floor((x + 100 + (back ? 8 : 0)) / 16), e = mod(x + 100 + (back ? 8 : 0), 16), n = hash(seg, k * 2 + (back ? 1 : 0), i);
      if (mod(x + 100, 12) < 2 && f >= 3 && f < 9) g.set(x, h, z, "timber:1");
      if ((f >= 5 && f < 6) || (old && n > 0.9)) continue;
      g.set(x, h + 1, z, e === 0 ? "timber:0.75" : n > 0.78 ? `deck:${q(2.25 + hash(seg, 5) * 0.5)}` : `timber:${q(1.5 + n * 0.6)}`);
    }
  }
  leftover(g, i, keep);
  return g;
}

// 門の通路の両脇。真っすぐな石の壁を、段の高さに合わせて積み、上に手すりを付ける。客席の斜めの切り口は、この壁の中に隠れる
function gate(x0: number): Grid {
  const g = new Grid(x0, -1, CX, x0 + 3, LIP + 6, Math.ceil(O + IN));
  for (let x = x0; x < x0 + 4; x++) for (let z = CX; z <= O + IN; z++) {
    const b = bayAngle(Math.floor((ang(x, z) + Math.PI) / STEP)), r = (x + 0.5 - O) * Math.sin(b) + (z + 0.5 - O) * Math.cos(b);
    if (r < RF || r >= RT) continue;
    const h = tierAt(r) * RISE, mid = x > x0 && x < x0 + 3;
    g.box(x, -1, z, x, h, z, (_, y) => (y === h ? "cream:2" : ashlar(z, y + 3, false, 8)));
    if (mid) g.box(x, h + 1, z, x, h + 4, z, (_, y) => (y === h + 4 ? "cream:2.75" : mod(z, 6) < 2 ? "cream:2" : null));
  }
  return g;
}

// 客席のいちばん上の手すり。内側にだけ透かしを彫り、外の面は閉じる（手前の壁を隠したときの切り口になる）。外の面は横の目地と、外へ 1 出した 2 本の帯で締める
const BAND = N * RISE, parapet = (u: number, y: number) => (mod(y - BAND, 5) === 0 || mod(u + (mod(Math.floor((y - BAND) / 5), 2) ? 6 : 0), 12) === 0 ? "cream:1.75" : `cream:${q(2.1 + hash(Math.floor(u / 12), y >> 2, 4) * 0.3)}`);
function rimBay(i: number): Grid {
  const a = bayAngle(i), Z0 = Math.floor(RT - 1), Z1 = Math.ceil(IN), X = Math.ceil((Z1 + 1) * TAN + 1), g = new Grid(-X, -1, Z0, X - 1, LIP, Z1);
  // 透かしの一部は、古い石で塞いだまま
  const shut = hash(i, 88) > 0.7, sx = Math.round((hash(i, 89) - 0.5) * 16), old = !fixed(bayAngle(i)) && hash(i, 87) > 0.45;
  for (let z = Z0; z <= Z1; z++) for (let x = -X; x < X; x++) {
    const [wx, wz] = world(a, x, z), r = z + 0.5;
    if (!spread(x, z) || r < RT - 1 || r >= IN + 1 || wz < DECK.z1 || inGate(Math.floor(wx), Math.floor(wz))) continue;
    const u = i * 40 + x, open = !(shut && Math.abs(x - sx) < 7);
    if (r >= IN) { for (const y of [BAND - 1, BAND, LIP]) g.set(x, y, z, y === LIP ? "cream:2.75" : y === BAND ? "cream:2.5" : "cream:1.5"); continue; }
    g.box(x, -1, z, x, LIP, z, (_, y) => (y === LIP ? "cream:2.75" : y > LIP - 8 && y < LIP - 1 && mod(u, 6) > 2 && r < RT + 1.5 ? (open ? null : `lime:${q(1.5 + hash(u >> 1, y >> 1, 3) * 0.5)}`) : y === BAND ? "cream:2.5" : y > BAND ? parapet(u, y) : y < 4 ? (y === 3 ? "stone:1.5" : "stone:1.25") : ashlar(u, y, old && y > 8 && y < BAND - 4, 4)));
  }
  return g;
}
function lantern(): Grid {
  const g = new Grid(-2, 0, -2, 2, 7, 2);
  return g.box(-1, 0, -1, 1, 0, 1, iron).box(-1, 1, -1, 1, 5, 1, (x, y, z) => (y === 5 || (x !== 0 && z !== 0) ? iron : "glow:1.5")).set(0, 6, 0, iron);
}

// 外の壁の柱間。客席の上に回廊のアーチ、2 段目に空の抜ける窓、上に胸壁。境には付け柱を出して継ぎ目を隠す。
// アーチの使いみちは柱間ごとに変える: 開いたまま、奥に物入れの扉、灯りを吊る、催しの布を垂らす、古い石で塞いだまま
const ARCH: Partial<Record<number, string>> = { 2: "door", 3: "walled", 5: "cloth", 6: "lamp", 7: "door", 9: "cloth", 10: "lamp", 11: "walled", 13: "door", 18: "door", 20: "walled", 21: "lamp", 22: "cloth", 23: "door", 26: "lamp", 27: "cloth", 28: "walled", 30: "door" };
function pennant(g: Grid, x: number, y: number, z: number, c: string) { for (let k = 1; k <= 13; k++) { const hh = Math.round(4.5 * (1 - k / 14)); for (let dy = -hh; dy <= hh; dy++) g.set(x + k, y + dy, z, `${c}:${dy === hh ? 2.5 : 2}`); } }
function arcadeBay(i: number, end: number): Grid {
  const a = bayAngle(i), low = Math.abs(a) < 0.45, y0 = low ? 0 : LIP - 4, Z0 = Math.floor(IN - 4), Z1 = Math.ceil(OUT), X = Math.ceil((Z1 + 1) * TAN + 1);
  const g = new Grid(-X, y0, Z0, X - 1, TOP + 30, Z1), fix = fixed(a), broken = a >= GAP[0] && a < GAP[1], kind = fix ? "open" : ARCH[i] ?? "open", cloth = section(a);
  for (let z = Z0; z <= Z1; z++) for (let x = -X; x < X; x++) {
    const [wx, wz] = world(a, x, z), e = z + 0.5 - IN;
    if (!spread(x, z) || e < -3 || z + 0.5 >= OUT || (e < 0 && wz < DECK.z1)) continue; // 舞台の脇の塔とは重ねない
    const dx = Math.abs(wx - O), south = wz > O, tower = south && dx >= 34.5 && dx < 54;
    if (south && dx < 34.5) continue; // 門の口。上も開けておく
    const v = x + 0.5, edge = Math.abs(v) > (z + 1) * TAN - 4, u = i * 40 + x;
    const old = (y: number) => !fix && y < 64 && hash(Math.floor(u / 30), Math.floor(y / 21), 93) > 0.55;
    const top = tower ? TOP + 16 : broken ? TOP - 12 - Math.floor(hash(Math.floor(u / 7), 5) * 3) * 4 : TOP, whole = top >= TOP;
    for (let y = y0; y < top + 6; y++) {
      let c = null;
      if (fix && e >= -3 && e < -1 && mod(u, 18) < 2 && y >= LIP) c = y > TOP + 5 ? null : mod(y, 11) < 2 ? "rope:1.5" : "timber:1.5"; // 足場の柱
      else if (fix && e >= -3 && e < 0 && (y === 68 || y === 86)) c = mod(u, 5) === 0 ? "timber:0.75" : "deck:1.75"; // 足場の板
      else if (y >= top) {
        // 上の縁。外に狭間のある胸壁、内に低い縁石。欠けた所は、崩れた石が少し残る。古い柱間は胸壁の歯が抜け、通路に草が出る
        if (!whole) c = y === top && hash(u >> 1, Math.floor(e / 3), 7) > 0.6 ? "stone:2" : null;
        else if (e >= 13) c = y < top + 2 || (mod(u, 10) < 5 && !(hash(Math.floor(u / 10), 77) > 0.86 && y > top + 2)) ? (y === top + 5 || (y === top + 1 && mod(u, 10) >= 5) ? "cream:2.75" : "cream:2.25") : null;
        else if (e < 1 && y < top + 2) c = y === top + 1 ? "cream:2.75" : "cream:2";
        else if (y === top && e < 12 && old(60) && hash(u >> 1, Math.floor(e) >> 1, 78) > 0.9) c = `grass:${hash(u, e) > 0.5 ? 2.25 : 1.75}`;
      } else if (e < 0) {
        // 内へ出る物: 柱間の境の付け柱、アーチの台の帯、1 段目と 2 段目の上の蛇腹。古い石の目地からは草が出る
        if ((y >= 66 && y < 70) || (whole && y >= top - 4)) c = trim(false, y === 69 || y === top - 1 ? 2.75 : y === 66 || y === top - 4 ? 1.75 : 2.25);
        else if (edge && e >= -2 && y >= LIP) c = trim(old(y), mod(y, 7) === 0 ? 1.9 : 2.4);
        else if (e >= -1 && (y === 56 || y === 57) && Math.abs(v) >= 8) c = trim(false, y === 57 ? 2.75 : 2);
        else if (e >= -1 && y > LIP && y < 64 && mod(y, 7) === 0 && old(y) && Math.abs(v) >= 12 && hash(u >> 1, y, 79) > 0.9) c = "grass:2";
      } else {
        const r1 = v * v + (y - 54) ** 2, r2 = v * v + (y - 84) ** 2;
        const arch = y >= LIP && Math.abs(v) < 9 && (y < 54 || r1 < 9 ** 2), win = y >= 74 && Math.abs(v) < 6 && (y < 84 || r2 < 6 ** 2);
        if (arch) {
          // 回廊の奥の暗がり。塞いだアーチは 2 奥に古い石を積み、扉のアーチは 7 奥に板戸を立てる
          if (kind === "walled" && e >= 2) c = mod(y, 6) === 0 || mod(x + (mod(Math.floor(y / 6), 2) ? 5 : 0), 10) === 0 ? "lime:1" : `lime:${q(1.5 + hash(Math.floor((x + 40) / 10), Math.floor(y / 6), i) * 0.5)}`;
          else if (kind === "door" && e >= 7) c = e < 8 ? (y === 47 || y === 52 ? iron : mod(x, 4) === 0 ? "timber:0.75" : `timber:${q(1.25 + hash(x >> 2, i) * 0.5)}`) : "timber:0.5";
          else c = e < 9 ? null : e < 10 ? "slate:0.75" : "slate:1";
          if (kind === "cloth" && e >= 1 && e < 2 && y >= 44 && Math.abs(v) < 7 && y - 44 >= Math.abs(v) * 0.6) c = mod(Math.floor(v + 7), 5) < 1 ? "gold:2" : `${cloth}:${q(1.75 + (v > 0 ? -0.25 : 0))}`;
        } else if (win && !tower) c = null; // 空の抜ける窓
        else if (y >= LIP && Math.abs(v) < 11 && (y < 54 || r1 < 11.5 ** 2) && e < 2) c = e < 1 && old(y) && hash(x >> 1, y >> 1, i + 40) > 0.85 ? null : trim(old(y), mod(Math.floor(Math.atan2(y - 54, v) * 3.6), 2) ? 2.75 : 2);
        else if (!tower && y >= 72 && Math.abs(v) < 8 && (y < 84 || r2 < 8 ** 2) && e < 2) c = trim(false, mod(y, 4) < 2 ? 2.75 : 2.25);
        else if (y === top - 1) c = whole ? "lime:2.25" : "stone:1.75"; // 上の通路の敷石
        else c = fix && y > 50 ? `stone:${q(2.1 + hash(u >> 3, y >> 3, 8) * 0.5)}` : ashlar(u + e * 3, y, old(y), i & 7);
      }
      // 組の端の切り口。表と裏の 1 枚と上の縁は切石のまま、中は割り石とモルタルの芯にする（隣の組を隠したときに、断面に見える）
      if (c && x * end > 0 && Math.abs(v) > (z + 1) * TAN - 1 && e >= 1 && e < 15 && y < top - 1 && y > y0 + 1 && !c.startsWith("glow")) c = ["stone:1.25", "lime:0.75", "stone:1", "lime:1"][Math.floor(hash(Math.floor(e / 2), Math.floor(y / 2), i) * 4)];
      if (c) g.set(x, y, z, c);
    }
  }
  // アーチに吊る灯り。鎖と鉄の枠の中に、灯の玉
  if (kind === "lamp") g.box(0, 55, Math.round(IN + 4), 0, 62, Math.round(IN + 4), iron).box(-2, 46, Math.round(IN + 2), 1, 54, Math.round(IN + 5), (x, y, z) => (y === 46 || y === 54 || ((x === -2 || x === 1) && (z === Math.round(IN + 2) || z === Math.round(IN + 5))) ? iron : "glow:1.75"));
  // 帆柱と三角の旗。柱間 4 つおきに、上の通路の真ん中に立てる
  if (i % 4 === 2 && !fix && !low) {
    const z = Math.round(IN + 8);
    g.box(-1, TOP, z - 1, 0, TOP + 26, z, (_, y) => (mod(y, 9) < 2 ? "rope:1.5" : "timber:1.75")).box(-2, TOP + 27, z - 2, 1, TOP + 28, z + 1, "gold:2");
    pennant(g, 0, TOP + 21, z, SECTION[(i >> 2) % 3]!);
  }
  // 直している一角の上の通路に、積んだ石と、2 本の柱を上で合わせた滑車
  if (i === 25) {
    const z = Math.round(IN + 6), y = TOP - 12;
    g.box(-6, y, z - 3, 5, y + 5, z + 3, (x, yy) => (x === -6 || yy === y || mod(x + 6, 6) === 0 ? "stone:1.75" : "stone:2.5")).box(-14, y, z - 2, -9, y + 4, z + 2, "stone:2.25");
    for (let k = 0; k < 32; k++) for (const s of [-1, 1]) { const x = Math.round(s * 10 * (1 - k / 32)), zz = z + Math.round(4 * (1 - k / 32)); g.box(x, y + k, zz, x + 1, y + k, zz + 1, mod(k, 9) < 1 ? "rope:1.5" : "timber:1.5"); }
    g.box(-1, y + 31, z - 1, 1, y + 34, z + 1, iron).box(0, y + 10, z, 0, y + 30, z, "rope:1.5").box(-3, y + 6, z - 2, 2, y + 9, z + 2, (_, yy) => (yy === y + 9 ? "stone:2.75" : "stone:2.25"));
  }
  return g;
}
// 舞台の奥の壁。2 段の付け柱と 3 つの扉、上に破風
function scaena(): Grid {
  const Z0 = Math.floor(O - IN), g = new Grid(DECK.x0, 0, Z0, DECK.x1 - 1, TOP + 18, BACK + 8);
  for (let z = Z0; z <= BACK; z++) for (let x = DECK.x0; x < DECK.x1; x++) {
    const d = dist(x, z);
    if (d >= IN) continue;
    const u = x - CX;
    for (let y = 0; y < TOP; y++) {
      const door = (c: number, w: number, h: number) => Math.abs(u - c + 0.5) < w / 2 && y >= DECK.h && (y < DECK.h + h - w / 2 || Math.hypot(u - c + 0.5, y - (DECK.h + h - w / 2)) < w / 2);
      const big = door(0, 26, 42), small = door(-57, 16, 32) || door(57, 16, 32);
      const nu = Math.abs(Math.abs(u) - 32) < 7 ? Math.abs(u) - 32 : Math.abs(u) - 57, niche = y >= 66 && y < 88 && Math.abs(nu) < 7 && (y < 81 || Math.hypot(nu, y - 81) < 7);
      const depth = big || small || niche ? 4 : 0;
      if (z > BACK - depth) continue;
      let c;
      if (z === BACK - depth && depth) c = big || small ? (mod(y, 11) === 6 ? iron : mod(u, 4) === 0 ? "timber:0.5" : planks(u + 40, y)) : "red:1.5";
      else if (y >= TOP - 6) c = y === TOP - 1 ? "cream:2.75" : "cream:2.25";
      else if (y >= 56 && y < 64) c = y === 63 ? "cream:2.75" : y < 58 ? "cream:2.25" : "red:1.75"; // 1 段目の上の帯（赤い小壁）
      else if (y < DECK.h + 4) c = y === DECK.h + 3 ? "cream:2.5" : "lime:1.75";
      else c = d >= IN - 1.5 ? "lime:1.5" : ashlar(u + 300, y, false, 6);
      g.set(x, y, z, c);
    }
  }
  // 付け柱。下の段は 6 本、上の段は 6 本。壁から 7 まで出す
  for (const c of [-20, -44, -70, 20, 44, 70]) {
    const x = CX + c;
    g.box(x - 6, DECK.h, BACK + 1, x + 5, DECK.h + 3, BACK + 7, (_, y) => `cream:${y === DECK.h + 3 ? 2.75 : 1.75}`);
    for (let y = DECK.h + 4; y < 52; y++) for (let a = -5; a < 5; a++) for (let b = 0; b < 6; b++) if (Math.hypot(a + 0.5, b - 0.5) < 5) g.set(x + a, y, BACK + 1 + b, mod(Math.floor(Math.atan2(b - 0.5, a + 0.5) * 5), 3) === 0 ? "cream:1.75" : "cream:2.5");
    g.box(x - 6, 52, BACK + 1, x + 5, 55, BACK + 7, (_, y) => (y === 52 ? "gold:1.75" : `cream:${y === 55 ? 2.75 : 2.25}`));
    for (let y = 64; y < 86; y++) for (let a = -4; a < 4; a++) for (let b = 0; b < 5; b++) if (Math.hypot(a + 0.5, b - 0.5) < 4) g.set(x + a, y, BACK + 1 + b, mod(Math.floor(Math.atan2(b - 0.5, a + 0.5) * 4), 3) === 0 ? "cream:2" : "cream:2.5");
    g.box(x - 5, 86, BACK + 1, x + 4, 88, BACK + 6, (_, y) => `cream:${y === 88 ? 2.75 : 2}`);
  }
  // 1 段目の上の蛇腹と、上の蛇腹。全幅に回す
  g.box(DECK.x0, 64, BACK + 1, DECK.x1 - 1, 65, BACK + 7, (_, y) => `cream:${y === 65 ? 2.75 : 2}`).box(DECK.x0, TOP - 6, BACK + 1, DECK.x1 - 1, TOP - 5, BACK + 6, (_, y) => `cream:${y === TOP - 5 ? 2.75 : 1.75}`);
  for (let x = DECK.x0; x < DECK.x1; x += 4) g.box(x, 62, BACK + 1, x + 1, 63, BACK + 3, "cream:1.5");
  // 真ん中の破風。縁は生成り、中は赤、真ん中に金の円盤。頂きと両端に飾り
  for (let x = -36; x < 36; x++) {
    const hh = Math.round(15 * (1 - Math.abs(x + 0.5) / 36));
    for (let y = 0; y <= hh; y++) {
      const rimmed = y >= hh - 1 || y < 2, z1 = rimmed ? BACK + 4 : BACK + 1;
      g.box(CX + x, TOP + y, BACK - 6, CX + x, TOP + y, z1, rimmed ? `cream:${y >= hh - 1 ? 2.75 : 2.25}` : Math.hypot(x + 0.5, y - 6) < 4 ? "gold:2" : "red:1.5");
    }
  }
  for (const [x, y] of [[-1, 15], [-36, 1], [34, 1]] as const) g.box(CX + x, TOP + y + 1, BACK + 1, CX + x + 2, TOP + y + 3, BACK + 3, "gold:1.75");
  // 真ん中の紋（月桂の輪）。催しの日は、ここに演目の札を掛ける
  for (let x = -14; x < 14; x++) for (let y = -14; y < 14; y++) { const r = Math.hypot(x + 0.5, y + 0.5), leaf = r > 9 && r < 13 && mod(Math.floor(Math.atan2(y + 0.5, x + 0.5) * 5), 2) === 0; if (r < 13.5) g.box(CX + x, 77 + y, BACK + 1, CX + x, 77 + y, BACK + (leaf ? 3 : r > 12.5 ? 2 : 1), leaf ? (y < -9 ? "gold:1.5" : "gold:2") : r > 12.5 ? "cream:2.75" : r < 4 ? "red:2" : "red:1.5"); }
  return g;
}
// 舞台の脇の塔（s = -1 が西、1 が東）。上は見晴らし台で、奥に瓦屋根の小屋。演者の出入り口は舞台の側に開け、正面には古い石で塞いだアーチと火皿
function wing(s: number): Grid {
  const r = Math.ceil(IN), X0 = s < 0 ? CX - r : DECK.x1, X1 = s < 0 ? DECK.x0 - 1 : CX + r, Z0 = Math.floor(O - IN), f = DECK.z1 - 1, H = 66;
  const g = new Grid(X0, 0, Z0, X1, 116, DECK.z1 + 8);
  // 塔の横の壁は同じ奥行きなら石の積み方も同じ。高さごとの色を一度だけ求める。
  for (let z = Z0; z < DECK.z1; z++) {
    const stones: string[] = [];
    for (let x = X0; x <= X1; x++) {
      const d = dist(x, z);
      if (d >= IN) continue;
      const u = z >= f ? x : z;
      for (let y = 0; y < H; y++) {
        let c;
        if (y === H - 1) c = pave(x, z);
        else if (y >= H - 4) c = "cream:2.25";
        else if (d >= IN - 1.5) c = "lime:1.5";
        else if (y >= 30 && y < 33) c = trim(false, y === 32 ? 2.75 : 2);
        else if (z < f && stones[y]) c = stones[y];
        else {
          const old = hash(Math.floor(u / 20), y >> 4, 97 + s) > 0.7;
          c = stones[y] = ashlar(u + (s > 0 ? 500 : 0), y, old, 7);
        }
        g.set(x, y, z, c);
      }
    }
  }
  // 正面のアーチ。前は客席に向いた出入り口だったが、今は古い石で塞いである（客席の段が前をふさぐため）
  const c = s < 0 ? 116 : W * T - 117;
  for (let x = c - 13; x <= c + 13; x++) for (let y = 0; y < 44; y++) {
    const dx = Math.abs(x + 0.5 - c), open = dx < 10 && (y < 32 || Math.hypot(dx, y - 32) < 10), rimmed = !open && dx < 13 && (y < 32 || Math.hypot(dx, y - 32) < 13);
    if (open) g.del(x, y, f).set(x, y, f - 1, mod(y, 6) === 0 || mod(x + (mod(Math.floor(y / 6), 2) ? 5 : 0), 10) === 0 ? "lime:1" : `lime:${q(1.5 + hash(Math.floor((x + 40) / 10), Math.floor(y / 6), 5 + s) * 0.5)}`);
    else if (rimmed) g.set(x, y, f + 1, trim(false, mod(Math.floor(Math.atan2(y - 32, x + 0.5 - c) * 3.6), 2) && y > 30 ? 2.75 : 2.1));
  }
  // 演者の出入り口。舞台に向いた横の面に開け、奥へ 8 引いて暗くする。縁は生成りの石
  const fx0 = s < 0 ? DECK.x0 - 1 : DECK.x1, cz = DECK.z0 + 38;
  for (let z = cz - 13; z <= cz + 13; z++) for (let y = DECK.h; y < DECK.h + 42; y++) {
    const dz = Math.abs(z + 0.5 - cz), yy = y - DECK.h, open = dz < 9 && (yy < 26 || Math.hypot(dz, yy - 26) < 9), rimmed = !open && dz < 12 && (yy < 26 || Math.hypot(dz, yy - 26) < 12);
    if (open) { for (let k = 0; k < 8; k++) g.del(fx0 + s * k, y, z); g.set(fx0 + s * 8, y, z, "slate:0.75"); }
    else if (rimmed) g.set(fx0, y, z, trim(false, mod(Math.floor(Math.atan2(yy - 26, z + 0.5 - cz) * 3.6), 2) && yy > 24 ? 2.75 : 2.1));
  }
  // 見晴らし台の手すり（正面と舞台側）
  for (let x = X0; x <= X1; x++) if (g.get(x, H - 1, f - 2)) g.box(x, H, f - 2, x, H + 5, f - 1, (_, y) => (y === H + 5 ? "cream:2.75" : mod(x, 5) < 2 || y === H ? "cream:2" : null));
  const ix = s < 0 ? DECK.x0 - 2 : DECK.x1; for (let z = DECK.z0 + 6; z < f - 2; z++) g.box(ix, H, z, ix + 1, H + 5, z, (_, y) => (y === H + 5 ? "cream:2.75" : mod(z, 5) < 2 || y === H ? "cream:2" : null));
  // 瓦屋根の小屋。窓は 2 つ
  const px0 = s < 0 ? 118 : W * T - 153, b = { x0: px0, x1: px0 + 34, z0: 92, z1: 128 };
  g.box(b.x0, H, b.z0, b.x1, H + 21, b.z1, (x, y, z) => (y >= H + 19 ? "cream:2.5" : y === H + 18 ? "cream:1.75" : ashlar(z === b.z1 ? x : z, y, false, 9 + s)));
  const fx = s < 0 ? b.x1 : b.x0;
  for (const [wx, wz, along] of [[b.x0 + 9, b.z1, true], [b.x0 + 25, b.z1, true], [fx, b.z0 + 18, false]] as const) for (let k = -3; k < 3; k++) for (let y = H + 4; y < H + 15; y++) {
    if (y >= H + 12 && Math.hypot(k + 0.5, y - (H + 12)) >= 3) continue;
    const c = mod(k, 3) === 2 || y === H + 9 ? "timber:1" : "pane:1.5"; // 窓。昼は空を映し、日が落ちると中の灯りで光る
    if (along) g.del(wx + k, y, wz).set(wx + k, y, wz - 1, c); else g.del(wx, y, wz + k).set(wx - s, y, wz + k, c);
  }
  hip(g, b, H + 23, { mat: "red", out: 4, run: 3, rise: 2, seed: s < 0 ? 21 : 22 });
  // 見晴らし台の前の角の火皿。柱に青銅の鉢を載せる。塔の正面より前（客席のマス）には出さない
  const bx = s < 0 ? 155 : W * T - 156, bz = f - 5;
  g.box(bx - 1, H, bz - 1, bx, H + 5, bz, iron);
  for (let y = H + 6; y < H + 10; y++) F.disc(g, bx, bz, 2.4 + (y - H - 6) * 0.4, y, y, (x, yy, z) => (yy === H + 6 || Math.hypot(x + 0.5 - bx, z + 0.5 - bz) > 1.9 + (yy - H - 6) * 0.4 ? `bronze:${yy === H + 9 ? 1.75 : 1.25}` : null));
  F.disc(g, bx, bz, 2.9, H + 9, H + 10, (x, y, z) => (hash(x, y, z) > 0.5 ? "glow:2.25" : "glow:1.25")); g.box(bx - 1, H + 11, bz - 1, bx, H + 13, bz, (_, y) => `glow:${y > H + 11 ? 2.75 : 2}`);
  return g;
}

// 床と段に置く小物。どれも足元の真ん中が原点で、高さは 12 まで
const propsOf = {
  // 素焼きの油の灯り。段の縁に並べる
  oil: () => new Grid(-2, 0, -2, 2, 4, 2).box(-2, 0, -1, 1, 1, 1, "hide:1.25").box(-1, 2, -1, 0, 2, 0, "hide:1.75").set(1, 2, 0, "hide:1").box(-1, 3, 0, -1, 4, 0, "glow:2"),
  // 青銅の低い火鉢。門の両脇の壁の手すりに載せる。壁は客席のマスに立つので、段の面から 12 を超えない高さにする（幅は壁の 4 に収める）
  brazier: () => { const g = new Grid(-3, 0, -3, 2, 7, 2); for (let y = 0; y < 4; y++) F.disc(g, -0.5, -0.5, 1.6 + y * 0.45, y, y, (x, yy, z) => (yy === 0 || Math.hypot(x + 1, z + 1) > 1.1 + yy * 0.45 ? `bronze:${yy === 3 ? 1.75 : 1.25}` : null)); F.disc(g, -0.5, -0.5, 2.2, 3, 4, (x, y, z) => (hash(x, y, z) > 0.5 ? "glow:2.25" : "glow:1.25")); return g.box(-1, 5, -1, 0, 6, 0, "glow:2.75"); },
  // 巻いた敷物。催しの日に門から舞台へ敷く
  roll: (c = "red") => { const g = new Grid(-22, 0, -4, 22, 8, 4); for (let x = -21; x <= 21; x++) for (let y = 0; y < 8; y++) for (let z = -4; z < 4; z++) { const r = Math.hypot(y - 3.5, z + 0.5); if (r < 3.8) g.set(x, y, z, Math.abs(x) > 19 ? (r < 1.5 ? `${c}:1` : "gold:2") : mod(x, 9) < 1 ? "gold:1.75" : `${c}:${q(1.75 + (z > 0 ? -0.25 : 0) + (y > 5 ? 0.25 : 0))}`); } return g; },
  // 催しの道具を入れた木箱。蓋を少しずらし、中の三角旗がのぞく
  crate: () => { const g = new Grid(-7, 0, -6, 7, 12, 6); g.box(-6, 0, -5, 6, 8, 5, (x, y, z) => (Math.abs(x) === 6 || Math.abs(z) === 5 || y === 0 ? (y === 4 || mod(x, 6) === 0 ? "timber:0.75" : "timber:1.5") : null)); g.box(-5, 7, -4, 5, 7, 4, (x) => ["red:2", "cream:2.75", "sea:2", "gold:2"][mod(x, 4)]); g.box(-5, 8, -2, 7, 9, 5, (x, y) => (y === 9 ? `timber:${x > 4 ? 1.75 : 2}` : "timber:1.25")); return g; },
  // 予備の座布団を積んだ山
  cushions: () => { const g = new Grid(-9, 0, -6, 9, 10, 6); ([["red", 0, 0], ["sea", 1, 1], ["green", -1, 0], ["red", 1, -1]] as const).forEach(([c, dx, dz], k) => g.box(-7 + dx, k * 2, -4 + dz, 6 + dx, k * 2 + 1, 4 + dz, (x, y, z) => (y === k * 2 + 1 ? (Math.abs(x - dx + 0.5) > 6 || Math.abs(z - dz) > 3 ? `${c}:1.75` : `${c}:2.25`) : `${c}:1.25`))); return g; },
  // 修理の資材。新しく切った石と、材木と、縄の束
  stones: () => { const g = new Grid(-14, 0, -10, 14, 12, 10); for (const [x, y, z] of [[-13, 0, -9], [-1, 0, -9], [-13, 0, 1], [-2, 0, 1], [-8, 6, -5]] as const) g.box(x, y, z, x + 11, y + 5, z + 7, (a, b, c) => (a === x || b === y || c === z ? "stone:1.75" : `stone:${q(2.4 + hash(x, z, y) * 0.4)}`)); g.box(5, 6, 2, 5, 6, 7, "stone:1.5"); return g; },
  timbers: () => { const g = new Grid(-20, 0, -6, 20, 6, 6); for (let i = 0; i < 5; i++) { const y = i < 3 ? 0 : 3, z = -5 + (i < 3 ? i * 4 : (i - 3) * 4 + 2); g.box(-19 + i, y, z, 18 - (i % 2) * 3, y + 2, z + 2, (x) => (x === 18 - (i % 2) * 3 ? "timber:2.75" : `timber:${q(1.5 + (i % 3) * 0.25)}`)); } return g; },
  coil: () => { const g = new Grid(-5, 0, -5, 5, 3, 5); for (let y = 0; y < 3; y++) F.disc(g, 0, 0, 4.6 - y * 0.6, y, y, (x, yy, z) => (Math.hypot(x + 0.5, z + 0.5) > 2.4 - yy * 0.4 ? (mod(Math.floor(Math.atan2(z + 0.5, x + 0.5) * 3), 2) ? "rope:1.5" : "rope:1.75") : null)); return g; },
  // 砂をならす熊手と、水桶。熊手は寝かせて置く
  rake: () => { const g = new Grid(-18, 0, -6, 18, 2, 6); g.box(-17, 0, 0, 12, 0, 0, "timber:1.75").box(13, 0, -5, 14, 1, 5, "timber:1.25"); for (let z = -5; z <= 5; z += 2) g.box(15, 0, z, 16, 0, z, iron); return g; },
  bucket: () => { const g = new Grid(-4, 0, -4, 4, 7, 4); F.disc(g, 0, 0, 3.6, 0, 6, (x, y, z) => (Math.hypot(x + 0.5, z + 0.5) < 2.6 && y > 0 ? (y === 5 ? "water:1.5" : null) : y === 1 || y === 5 ? iron : mod(Math.floor(Math.atan2(z + 0.5, x + 0.5) * 4), 2) ? "timber:1.5" : "timber:1.75")); return g.box(-3, 7, 0, 2, 7, 0, iron); },
  // 立て掛けずに寝かせた梯子。旗を張るのに使う
  ladder: () => { const g = new Grid(-24, 0, -6, 24, 2, 6); for (const z of [-5, 4]) g.box(-23, 0, z, 23, 1, z + 1, "timber:1.5"); for (let x = -20; x <= 20; x += 8) g.box(x, 1, -4, x + 1, 1, 3, "timber:1.25"); return g; },
};


export function arena(): RoomPlan {
  const room = loose(), parts = [room];
  room.pieces.push({ grid: floor(), at: [[0, 0, 0]], cull: below }, { grid: deck(), at: [[0, 0, 0]], cull: below });
  // 門の通路から横を見ると、壁の奥にある段と手すりも人を隠す。
  const sides = GATE.map((x, j) => {
    const part = loose([{ from: [x, O + RF - 10], to: [x, O + IN], height: LIP + 8 }]);
    part.pieces.push({ grid: gate(j ? x : x - 4), at: [[0, 0, 0]], cull: below });
    parts.push(part);
    return part;
  });
  for (let i = 0; i < BAYS; i++) {
    const section = i >= 14 && i <= 17 ? sides[i < 16 ? 0 : 1]! : room;
    for (const grid of [seatBay(i), rimBay(i)]) section.pieces.push({ grid, at: [[O, 0, O, bayAngle(i)]], cull: seam() });
  }
  // 客席のいちばん上の手すりの灯り（柱間ふたつおき）と、1 段目の縁の油の灯り（通路と門を避けて柱間ふたつおき）
  const rail: [number, number, number][] = [], foot: [number, number, number][] = [];
  for (let i = 0; i < BAYS; i += 2) {
    const a = -Math.PI + ((i + 0.5) / BAYS) * Math.PI * 2, d = RT + 1.5, x = Math.round(O + Math.sin(a) * d), z = Math.round(O + Math.cos(a) * d);
    if (z > DECK.z1 + 6 && !(Math.abs(x + 0.5 - O) < 40 && z > O)) rail.push([x, z, a]);
    const b = -Math.PI + ((i + 1) / BAYS) * Math.PI * 2, [fx, fz] = [O + Math.sin(b) * (RF + 0.8), O + Math.cos(b) * (RF + 0.8)];
    if (fz > DECK.z1 + 10 && !(Math.abs(fx - O) < 50 && fz > O)) foot.push([fx, fz, b]);
  }
  // 床と段の小物・手すりの灯りをまとめる。塔の旗は塔と一緒に消す。
  const brz: Spot[] = [[GATE[0] - 2, O + RT - 10], [GATE[1] + 2, O + RT - 10]];
  room.pieces.push(
    { grid: propsOf.oil(), at: foot.map(([x, z, b]) => [x, RISE, z, b]), cull: below },
    { grid: propsOf.brazier(), at: brz.map(([x, z]) => [x, N * RISE + 5, z]), cull: below },
    { grid: lantern(), at: rail.map(([x, z, a]) => [x + 0.5, LIP + 1, z + 0.5, -a]), cull: below },
    { grid: propsOf.bucket(), at: [[O - 32, 0, O + 72], [O - 40, 0, O + 64]], cull: below },
    { grid: propsOf.coil(), at: [[O + 80, 0, O + 4], [O + 64, DECK.h, DECK.z0 + 30]], cull: below },
    { grid: propsOf.cushions(), at: [[O + 50, 0, DECK.z1 + 36, -0.3], [O - 76, DECK.h, DECK.z0 + 24, 0.2]], cull: below },
  );
  const props: [Grid, number, number, number, number][] = [[propsOf.stones(), O + 70, 0, O - 18, 0.5], [propsOf.timbers(), O + 62, 0, O + 18, 1.2], [propsOf.rake(), O - 52, 0, O + 52, 0.9], [propsOf.ladder(), O - 76, 0, O + 12, 1.3],
    [propsOf.roll("red"), O - 40, 0, DECK.z1 + 44, 0.25], [propsOf.crate(), O - 22, 0, DECK.z1 + 30, -0.2], [propsOf.roll("sea"), O + 20, DECK.h, DECK.z0 + 12, 0]];
  for (const [grid, x, y, z, turn] of props) room.pieces.push({ grid, at: [[x, y, z, turn]], cull: below });
  doorway(room, 10.5, D - 0.6, false);

  // 柱間を二つずつ消す。向きは組の中央から輪の中心へ。
  const edge = (angle: number): Spot => [O + IN * Math.sin(angle), O + IN * Math.cos(angle)];
  for (let i = 0; i < BAYS; i += 2) {
    const m = bayAngle(i) + STEP / 2;
    const wall = loose([{ from: edge(m - STEP), to: edge(m + STEP), height: TOP + 30, inward: [-Math.sin(m), -Math.cos(m)] }]);
    for (const j of [i, i + 1]) {
      const end = j === i ? -1 : 1;
      wall.pieces.push({ grid: arcadeBay(j, end), at: [[O, 0, O, bayAngle(j)]], cull: seam(-end) });
    }
    if (i === 14 || i === 16) {
      const x = GATE[i === 14 ? 0 : 1];
      parts.push({ ...wall, screens: [...wall.screens, { from: [x, O + IN - 10], to: [x, O + OUT], height: TOP + 16 }] });
    } else parts.push(wall);
  }
  const back = loose([{ from: [DECK.x0, BACK + 8], to: [DECK.x1, BACK + 8], height: TOP + 18, inward: [0, 1] }]);
  back.pieces.push({ grid: scaena(), at: [[0, 0, 0]], cull: north });
  parts.push(back);
  for (const side of [-1, 1]) {
    const x = side < 0 ? DECK.x0 : DECK.x1;
    const tower = loose([
      { from: [x, DECK.z1], to: [O + side * IN, DECK.z1], height: 117, inward: [0, 1] },
      { from: [x, BACK], to: [x, DECK.z1], height: 117 },
    ]);
    tower.pieces.push({ grid: wing(side), at: [[0, 0, 0]], cull: north });
    tower.pieces.push({ grid: F.banner(side < 0 ? "red" : "sea", 30), at: [[side < 0 ? 116 : W * T - 117, 46, DECK.z1 - 1]], cull: below });
    parts.push(tower);
  }
  return { parts, glows: [
    { at: [O, 62, DECK.z1 + 14], power: 1, reach: 320 },
    { at: [O - 150, 72, O - 10], power: 1.15, reach: 380 },
    { at: [O + 150, 72, O - 10], power: 1.15, reach: 380 },
    { at: [O, 72, O + 150], power: 1, reach: 380 },
  ] };
}
