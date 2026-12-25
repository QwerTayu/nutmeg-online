// 町の物。どれも足元の真ん中が原点で、1 マス = 23 ボクセル。
import { Grid, hash } from "./grid.js";

const q = n => Math.round(n * 4) / 4;
const mod = (a, n) => ((a % n) + n) % n;

// 石積みの 1 マス。石ごとに段を変え、上の縁を明るく、目地は null を返す。
export function brick(mat, u, y, { w = 10, h = 6, seed = 0, base = 2 } = {}) {
  const row = Math.floor(y / h), off = mod(row, 2) * (w >> 1) + Math.floor(hash(row, seed) * 4), n = Math.floor((u + off) / w);
  const pu = mod(u + off, w), py = mod(y, h);
  if (pu === 0 || py === 0) return null;
  const v = [-0.5, -0.25, 0, 0, 0, 0.25, 0.5][Math.floor(hash(n, row, seed) * 7)];
  const chip = hash(n, row, seed + 9) > 0.86 && pu > w - 4 && py < 3;
  return `${mat}:${q(base + v + (py === h - 1 ? 0.35 : 0) - (pu === w - 1 ? 0.25 : 0) - (chip ? 0.75 : 0))}`;
}

// 四角い石の塔身。目地は 1 マス奥に下がる。角には大きい隅石を積む。
function masonry(g, x0, y0, z0, x1, y1, z1, mat, o = {}) {
  const corner = o.quoin ?? "cream", dark = o.gap ?? `${mat}:0.75`;
  g.box(x0 + 1, y0, z0 + 1, x1 - 1, y1, z1 - 1, dark);
  const top = o.top ?? (() => y1);
  for (let y = y0; y <= y1; y++) {
    const shade = Math.max(0, 0.4 - (y - y0) * 0.03), row = Math.floor(y / 6), len = mod(row, 2) ? 7 : 4, py = mod(y, 6);
    const put = (x, z, u, a, b, seed) => {
      if (y > top(u, seed)) { if (x === x0 || x === x1 || z === z0 || z === z1) return; }
      const edge = Math.min(u - a, b - u);
      const c = edge <= len ? (py === 0 || edge === len ? null : `${corner}:${q(1.6 + (py === 5 ? 0.4 : 0) - shade + (hash(row, seed, a) - 0.5) * 0.5)}`)
        : brick(mat, u, y, { seed, base: 2 - shade, w: o.w ?? 10 });
      if (c) g.set(x, y, z, c);
    };
    for (let x = x0; x <= x1; x++) { put(x, z1, x, x0, x1, 1); put(x, z0, x, x0, x1, 2); }
    for (let z = z0; z <= z1; z++) { put(x0, z, z, z0, z1, 3); put(x1, z, z, z0, z1, 4); }
  }
  return g;
}
// 張り出した石の帯。角の石だけ継ぎ目を入れる
const band = (g, r, y0, y1, zr = r, lv = 2) => g.box(-r, y0, -zr, r - 1, y1, zr - 1, (x, y, z) => {
  const u = Math.abs(z + 0.5) > zr - 1 ? x : z;
  return `cream:${q(lv + (y === y1 ? 0.5 : -0.5) - (mod(u, 13) === 0 ? 0.5 : 0))}`;
});
const arch = (cx, y0, w, h) => (x, y) => {
  const dx = Math.abs(x + 0.5 - cx), top = y0 + h - w / 2;
  return y >= y0 && dx < w / 2 && (y <= top || dx * dx + (y + 0.5 - top) ** 2 < (w / 2) ** 2 + 0.5);
};
// 正面（z が大きい側）の壁に、縁石つきの穴をあける
function opening(g, cx, y0, w, h, z, depth, inside, frame = "cream") {
  const hole = arch(cx, y0, w, h), rim = arch(cx, y0, w + 4, h + 2);
  for (let x = Math.floor(cx - w / 2 - 3); x <= cx + w / 2 + 3; x++) for (let y = y0; y <= y0 + h + 3; y++) {
    if (hole(x, y)) { for (let k = 0; k < depth; k++) g.del(x, y, z - k); const c = inside(x - cx, y - y0); if (c) g.set(x, y, z - depth, c); }
    else if (rim(x, y)) g.set(x, y, z + 1, `${frame}:${mod(Math.floor(Math.atan2(y - y0 - h + w / 2, x + 0.5 - cx) * 4) + (y < y0 + h - w / 2 ? Math.floor(y / 4) : 0), 2) ? 2.25 : 1.5}`);
  }
}
const planks = (x, y) => `timber:${mod(x, 4) === 0 ? 0.5 : hash(Math.floor(x / 4), 3) > 0.5 ? 2 : 1.6}`;
const iron = "slate:0.5";
// 瓦 1 枚の色。列ごとに半分ずらし、下の縁を明るくする
const tile = (u, r, lip, seed = 0, mat = "red") => {
  const n = Math.floor((u + mod(r, 2) * 3) / 6), v = [1.5, 1.75, 2, 2, 2.25, 2.5][Math.floor(hash(n, r, seed) * 6)];
  return mod(u + mod(r, 2) * 3, 6) === 0 ? `${mat}:0.75` : `${mat}:${lip ? v + 0.25 : v}`;
};
// 這う蔦。茎の列ごとに高さを変え、葉を 2 マスの塊で出す
function ivy(g, x0, x1, y0, height, z, dx = 0) {
  for (let i = 0; i <= Math.abs(x1 - x0); i++) for (let y = 0; y < height; y++) {
    const c = i >> 1, r = y >> 1, tall = height * (0.35 + 0.65 * hash(c >> 1, 5)) * (1 - 0.5 * i / Math.abs(x1 - x0));
    if (y > tall || hash(c, r, 7) < 0.3) continue;
    const lv = q(0.75 + hash(c, r, 8) * 1.5), a = x0 + i * Math.sign(x1 - x0);
    if (dx) { g.set(z, y0 + y, a, `grass:${lv}`); if (hash(c, r, 11) > 0.7) g.set(z + dx, y0 + y, a, `grass:${q(lv + 0.5)}`); }
    else { g.set(a, y0 + y, z, `grass:${lv}`); if (hash(c, r, 11) > 0.7) g.set(a, y0 + y, z + 1, `grass:${q(lv + 0.5)}`); }
  }
}

function scaffold(g, r, y0, y1) {
  for (const x of [-r, r - 2]) for (const z of [-r, r - 2]) g.box(x, 0, z, x + 1, y1 + 9, z + 1, (_, y) => `timber:${y % 9 === 4 ? 1 : 2}`);
  for (let y = y0; y <= y1; y += 26) {
    g.box(-r - 1, y, r - 6, r, y + 1, r, (x, _, z) => `timber:${mod(z, 4) === 0 ? 1 : hash(Math.floor(x / 14), z >> 2) > 0.5 ? 2.5 : 2}`);
    g.box(r - 6, y, -r, r, y + 1, r, (x, _, z) => `timber:${mod(x, 4) === 0 ? 1 : 2}`);
    g.box(-r, y + 8, r, r, y + 9, r, "timber:1.5");
  }
  // 梯子
  for (let y = 0; y <= y1 + 6; y++) { g.set(-r + 6, y, r + 1, "timber:1"); g.set(-r + 13, y, r + 1, "timber:1"); if (y % 4 === 2) g.box(-r + 7, y, r + 1, -r + 12, y, r + 1, "timber:2.5"); }
}

// 広場の鐘楼。0 = 杭と縄だけの敷地、1〜4 = 建てている途中、5 = 完成。
export function belfry(stage) {
  const g = new Grid(-34, 0, -34, 33, 172, 38);
  if (stage === 0) {
    g.box(-26, 0, -26, 25, 1, 25, (x, _, z) => `soil:${hash(x >> 2, z >> 2) > 0.7 ? 0.5 : 1}`);
    for (const x of [-27, 24]) for (const z of [-27, 24]) g.box(x, 0, z, x + 2, 11, z + 2, (_, y) => `timber:${y > 9 ? 3 : 2}`);
    for (let i = -25; i < 24; i++) { const y = 8 - Math.round(2.4 * (1 - ((i + 0.5) / 25) ** 2)); g.set(i, y, 25, `rope:${i & 2 ? 2 : 1}`).set(i, y, -26, "rope:1").set(-26, y, i, "rope:1").set(25, y, i, "rope:1"); }
    // 切り出した石の山と、掘りかけの溝
    for (const [x, y, z, w, l] of [[-18, 2, -12, 13, 0], [-3, 2, -13, 11, 0.25], [-12, 9, -12, 12, 0.5], [9, 2, -6, 10, -0.25]])
      g.box(x, y, z, x + w, y + 6, z + 8, (a, b, c) => `stone:${2 + l + (b === y + 6 ? 0.5 : 0) - (a === x + w ? 0.5 : 0)}`);
    g.box(-16, 1, 6, 14, 1, 12, "soil:0").cut(-15, 1, 7, 13, 1, 11).box(-15, 0, 7, 13, 0, 11, "soil:0");
    g.box(12, 2, 14, 13, 17, 15, "timber:1.5").box(11, 0, 14, 14, 3, 15, "steel:0.5");
    return g;
  }
  const H = [0, 40, 66, 90, 122, 172][stage], full = stage === 5;
  const cap = y => Math.min(y, H - 1);
  g.box(-30, 0, -30, 29, 3, 29, (x, y, z) => `cream:${y === 3 ? (mod(x, 15) === 0 || mod(z, 15) === 0 ? 1 : 2) : 1.25}`);
  g.box(-27, 4, -27, 26, 7, 26, (x, y, z) => `cream:${y === 7 ? 2.25 : mod(Math.abs(z) > 25 ? x : z, 12) === 0 ? 0.75 : 1.5}`);
  g.box(-9, 0, 30, 8, 2, 34, (_, y) => `cream:${y === 2 ? 2.5 : 1.25}`).box(-9, 4, 27, 8, 5, 29, (_, y) => `cream:${y === 5 ? 2.5 : 1.25}`);
  masonry(g, -23, 8, -23, 22, cap(49), 22, "stone");
  // 左前と右後ろの控え壁。上へ行くほど細くする
  for (const [sx, sz] of [[-1, 1], [1, -1]]) for (let y = 8; y <= cap(38); y++) {
    const d = y < 22 ? 4 : y < 32 ? 3 : 2, X = sx < 0 ? -23 - d : 23, Z = sz > 0 ? 12 : -22;
    g.box(X, y, Z, X + d - 1, y, Z + 9, (x, _, z) => `cream:${y === 21 || y === 31 || y === 38 ? 2.5 : mod(y, 6) === 0 ? 0.75 : 1.5 + (hash(Math.floor(y / 6), sx) - 0.5) * 0.5}`);
  }
  if (H > 50) { band(g, 25, 50, 53); if (H > 54) masonry(g, -20, 54, -20, 19, cap(83), 19, "stone"); }
  if (stage < 4) {
    // 工事中の天端。中は空洞で、壁は石 1 段ずつ階段状に欠ける
    const r = H > 54 ? 20 : 23;
    g.cut(-r + 5, H - 26, -r + 5, r - 6, H, r - 6).box(-r + 5, H - 27, -r + 5, r - 6, H - 27, r - 6, (x) => `timber:${mod(x, 5) === 0 ? 0.25 : 1}`);
    for (let x = -r; x < r; x++) for (let z = -r; z < r; z++) { const u = Math.abs(z + 0.5) > r - 5 ? x : z + 100, low = Math.floor(hash(Math.floor(u / 9), z > 0 ? 1 : 2, stage) * 3.4), t = H - 6 * (z > 0 && Math.abs(x) < 15 ? Math.min(low, 1) : low); g.cut(x, t - (t % 6), z, x, H + 2, z); }
  }
  // 正面の扉と窓
  opening(g, 0, 8, 16, 25, 22, 3, (x, y) => (y === 6 || y === 17 ? iron : x > 4 && x < 6 && y > 10 && y < 13 ? "gold:2" : planks(Math.floor(x) + 40)));
  // 時計の文字盤。鐘の階の下に置く。できあがる前は、丸い穴と木の型枠だけ
  if (H > 80) for (let x = -13; x < 13; x++) for (let y = 56; y < 82; y++) {
    const dx = x + 0.5, dy = y + 0.5 - 69, r = Math.hypot(dx, dy), turn = mod(Math.atan2(dx, dy) / Math.PI * 6 + 0.5, 12), near = Math.abs(turn - Math.floor(turn) - 0.5);
    if (r > 12.4) continue;
    if (!full) { if (r > 10.4) g.set(x, y, 20, `cream:${mod(Math.floor(turn), 2) ? 2.25 : 1.5}`); else { g.del(x, y, 19).del(x, y, 18).del(x, y, 17); g.set(x, y, 17, "navy:0"); if (Math.abs(dx) < 1 || Math.abs(dy) < 1) g.set(x, y, 18, "timber:1.5"); } continue; }
    if (r > 10.4) { g.set(x, y, 20, "gold:1").set(x, y, 21, `gold:${dy > 5 ? 2.25 : dy < -5 ? 0.75 : 1.5}`); continue; }
    g.set(x, y, 20, r > 8 && near * r < 0.55 ? (Math.floor(turn) % 3 === 0 ? "red:1.5" : "navy:1") : r > 7.2 && r < 7.9 ? "cream:2" : "cream:2.75");
  }
  if (full) { // 10 時 10 分の針
    for (let i = 0; i < 6; i++) g.box(-1 - i, 69 + (i >> 1), 21, -1 - i, 70 + (i >> 1), 21, "navy:0");
    for (let i = 0; i < 8; i++) g.box(i, 69 + (i >> 1), 21, i, 69 + (i >> 1), 21, "navy:0");
    g.box(-1, 68, 21, 0, 69, 22, "gold:2");
  }
  if (stage >= 4) {
    // 鐘の階。四方を開け、柱と手すりだけ残す
    band(g, 23, 84, 87);
    masonry(g, -20, 88, -20, 19, 117, 19, "stone");
    g.cut(-16, 88, -16, 15, 117, 15);
    g.box(-16, 87, -16, 15, 87, 15, (x) => `timber:${mod(x, 5) === 0 ? 0.5 : 1.25}`);
    const hole = arch(0, 90, 24, 25);
    g.cut(-20, 88, -20, 19, 117, 19, (x, y, z) => hole(x, y) || hole(z, y));
    for (let u = -14; u < 14; u++) for (let y = 88; y < 98; y++) {
      const c = y > 95 ? `cream:${y === 97 ? 2.5 : 1.5}` : mod(u, 5) < 2 ? "cream:1.75" : y === 88 ? "cream:1" : null;
      if (c) for (const e of [-19, 18]) g.set(u, y, e, c).set(e, y, u, c);
    }
    for (let u = -17; u < 17; u++) for (let y = 98; y < 118; y++) if (!hole(u, y) && arch(0, 90, 28, 27)(u, y)) { const c = `cream:${mod(Math.floor(Math.atan2(y - 102, u + 0.5) * 5), 2) ? 2.25 : 1.5}`; g.set(u, y, 20, c).set(u, y, -21, c).set(20, y, u, c).set(-21, y, u, c); }
    band(g, 23, 118, 121);
  }
  if (stage === 4) {
    for (let i = 0; i < 20; i += 1) { const r = 21 - i; for (const s of [-1, 1]) { g.box(s < 0 ? -r : r - 2, 122 + i, -1, s < 0 ? -r + 1 : r - 1, 123 + i, 0, "timber:2"); g.box(-1, 122 + i, s < 0 ? -r : r - 2, 0, 123 + i, s < 0 ? -r + 1 : r - 1, "timber:2"); } }
    for (const r of [22, 14]) g.box(-r, 144 - r, -r, r - 1, 145 - r, r - 1, (x, _, z) => (Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) > r - 2 ? "timber:1.5" : null));
    g.box(-1, 122, -1, 0, 146, 0, "timber:1");
  }
  if (full) {
    // 鐘。梁から吊る
    g.box(-16, 114, -2, 15, 116, 1, (_, y) => `timber:${y === 116 ? 1.5 : 0.75}`);
    [[2, 113], [4, 111], [5, 109], [5, 107], [6, 105], [6, 103], [8, 101]].forEach(([r, y], i) => g.box(-r, y - 1, -r, r - 1, y, r - 1, (x, b, z) => (Math.abs(x + 0.5) + Math.abs(z + 0.5) > r * 1.5 + 0.5 ? null : `gold:${i === 6 ? 2 : i === 4 ? 0.5 : x < -r / 3 ? 2 : x > r / 2 ? 0.75 : 1.5}`)));
    g.box(-1, 97, -1, 0, 99, 0, "slate:0");
    // 四角錐の屋根。1 列ごとに 2 マス内へ入る
    for (let r = 0; r < 12; r++) { const s = 26 - r * 2, y = 122 + r * 3;
      g.box(-s, y, -s, s - 1, y + 2, s - 1, (x, b, z) => (Math.abs(x + 0.5) > s - 2 && Math.abs(z + 0.5) > s - 2 ? `red:${b === y + 2 ? 2.75 : 1.25}` : tile((Math.abs(z + 0.5) > s - 1.6 ? x : z) + 60, r, b === y, 2))); }
    g.box(-26, 121, -26, 25, 121, 25, "timber:0.75");
    g.box(-2, 158, -2, 1, 160, 1, "gold:1.5").box(-1, 161, -1, 0, 171, 0, "gold:1");
    // 風見は帆船
    g.box(-6, 164, 0, 6, 165, 0, "gold:2").box(-5, 163, 0, 4, 163, 0, "gold:1").box(-5, 167, 0, -2, 170, 0, "gold:2.5").box(1, 167, 0, 5, 169, 0, "gold:2");
    // 片側だけの旗。先を二つに割る
    for (let y = 22; y < 47; y++) for (let x = -21; x < -11; x++) if (!(y < 26 && Math.abs(x + 16) < 26 - y)) g.set(x, y, 24, `red:${x === -21 || x === -12 ? 1 : y > 44 ? 2.75 : 2}`);
    g.box(-23, 47, 23, -10, 47, 24, "gold:1.5");
    ["..gg..", ".g..g.", "..gg..", "gggggg", "..gg..", "g.gg.g", "gggggg", ".gggg."].forEach((row, r) => [...row].forEach((c, i) => c === "g" && g.set(-19 + i, 42 - r, 25, "gold:2")));
    g.box(14, 38, 23, 15, 39, 26, iron).box(13, 30, 24, 16, 37, 27, (x, y) => (y === 30 || y === 37 ? iron : "glow:1.5"));
    ivy(g, 22, 10, 8, 24, 23);
  } else if (stage < 4) scaffold(g, 30, Math.max(18, H - 28), H - 2);
  if (full) for (let i = 0; i < 26; i++) for (let y = 0; y < 44 - i; y++) { const c = i >> 1, r = y >> 1; if (hash(c, r, 21) > 0.35 && y < 44 * (0.4 + 0.6 * hash(c >> 1, 23))) g.set(23, 8 + y, 22 - i, `grass:${q(0.75 + hash(c, r, 22) * 1.5)}`); }
  return g;
}

// 速報の掲示板。文字の面（62×34）は news.js で作る。
export function board() {
  const g = new Grid(-46, 0, -13, 45, 82, 16);
  for (const x of [-36, 29]) {
    g.box(x - 3, 0, -7, x + 9, 5, 5, (a, y, z) => `stone:${y === 5 ? 2.5 : mod(a + (y > 2 ? 4 : 0), 7) === 0 || y === 2 ? 1 : 1.75}`);
    g.box(x, 6, -4, x + 6, 66, 2, (a, y) => `timber:${a === x || a === x + 6 ? 0.75 : hash(a, y >> 4) > 0.6 ? 1.5 : 1.15}`);
    for (const y of [14, 58]) g.box(x - 1, y, -5, x + 7, y + 2, 3, (a, b) => `slate:${b === y + 2 ? 2 : 1}`);
  }
  // 額縁と、奥まった板の面
  g.box(-34, 20, -3, 33, 58, 1, "timber:1.5").box(-35, 18, -3, 34, 21, 4, (x, y) => `timber:${y === 21 ? 2.5 : mod(x, 17) === 0 ? 0.75 : 1.75}`).box(-35, 56, -3, 34, 59, 4, (x, y) => `timber:${y === 59 ? 2.5 : 1.5}`);
  for (const x of [-35, 31]) g.box(x, 22, -3, x + 3, 55, 4, (a) => `timber:${a === x ? 2.25 : 1.5}`);
  for (const x of [-36, 29]) for (const y of [17, 54]) g.box(x, y, 3, x + 6, y + 6, 5, (a, b) => (a > x + 2 && a < x + 4 && b > y + 2 && b < y + 4 ? "gold:2" : (x < 0 ? a - x : x + 6 - a) + (y < 30 ? b - y : y + 6 - b) > 8 ? null : "gold:1"));
  // 小さな瓦屋根
  for (const s of [-1, 1]) for (let r = 0; r < 5; r++) { const y = 65 + r * 2, a = s > 0 ? 11 - r * 3 : -13 + r * 3; g.box(-42, y, Math.min(a, a - s * 3), 41, y + 2, Math.max(a, a - s * 3), (x, b) => tile(x + 60, r, b === y, 5)); }
  g.box(-43, 74, -3, 42, 76, 1, (x, y) => `red:${y === 76 ? 2.75 : mod(x, 9) === 0 ? 0.75 : 1.5}`);
  g.box(-39, 62, -10, 38, 64, 8, (x) => `timber:${mod(x, 13) < 2 ? 0.75 : 1.5}`);
  // 右の軒の信号旗と、左の柱の船の灯り
  [["red:2", "cream:2.5"], ["sea:2", "gold:2"], ["cream:2.5", "sea:1.5"], ["gold:2", "red:1.5"]].forEach(([a, b], i) => { const y = 56 - i * 9; g.box(38, y, 0, 44, y + 6, 0, (x, c) => (i % 2 ? (c > y + 3 ? a : b) : Math.abs(x - 41) + Math.abs(c - y - 3) < 3 ? b : a)); g.box(41, y + 7, 0, 41, y + 8, 0, "rope:1"); });
  g.box(-41, 50, -1, -37, 51, 0, iron).box(-44, 40, -3, -38, 49, 3, (x, y, z) => (y < 42 || y > 47 ? iron : (x === -44 || x === -38) && Math.abs(z) === 3 ? iron : Math.abs(z) === 3 || x === -44 || x === -38 ? "glow:1.5" : null));
  // 下の桟に、紙の知らせを留める
  for (const [x, y, w, h, c] of [[-24, 8, 9, 11, "cream:2.5"], [-13, 11, 7, 8, "rope:2"], [6, 9, 11, 10, "cream:2.25"]]) {
    g.box(x, y, 4, x + w, y + h, 4, (a, b) => (b === y && a > x + w - 3 ? null : b < y + h - 2 && mod(b, 3) === 0 && a > x + 1 && a < x + w - 1 - hash(b, x) * 4 ? "leather:1.5" : c)); g.set(x + (w >> 1), y + h, 5, "red:3");
  }
  g.box(-33, 12, -1, 28, 13, 3, "timber:1");
  return g;
}

// 葉。4 マスの塊で楕円を埋め、塊ごとに明るさを変える
function leaves(g, list, seed, mat = "grass", n = 4) {
  const [x0, y0, z0] = g.min, [w, h, d] = g.size;
  for (let y = y0; y < y0 + h; y++) for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) {
    const a = Math.floor(x / n), b = Math.floor(y / n), c = Math.floor(z / n);
    let best = 9, part = null;
    for (const e of list) { const v = ((a * n + n / 2 - e[0]) / e[3]) ** 2 + ((b * n + n / 2 - e[1]) / e[4]) ** 2 + ((c * n + n / 2 - e[2]) / e[3]) ** 2; if (v < best) { best = v; part = e; } }
    if (best + (hash(a * 7 + c, b, seed) - 0.5) * 0.22 > 0.95) continue;
    const up = (y - part[1]) / part[4], tuft = hash(x >> 1, (y >> 1) * 3 + (z >> 1), seed + 3);
    g.set(x, y, z, `${mat}:${q(Math.max(0.25, Math.min(3, 1.5 + up * 0.95 + (hash(a, b, c + seed) - 0.5) * 0.5 + (tuft > 0.8 ? 0.5 : tuft < 0.15 ? -0.5 : 0))))}`);
  }
}
const bark = (x, y, z) => `leather:${[0.5, 1, 1.5, 1.15][mod(x + (z >> 1) + (y >> 3), 4)]}`;
// 幹と根元。葉のある木と、葉を落とした木で同じ形を使う
function trunk(g, s) {
  for (let y = 0; y < 42; y++) { const r = y < 3 ? 5 : y < 7 ? 4 : 3, dx = y > 16 ? s * Math.min(3, (y - 16) >> 3) : 0; g.box(-r + dx, y, -r, r - 1 + dx, y, r - 1, (x, b, z) => (y < 7 && Math.abs(x + 0.5 - dx) > r - 1 && Math.abs(z + 0.5) > r - 1 ? null : bark(x, b, z))); }
  g.box(4, 0, 1, 7, 1, 3, bark).box(-8, 0, -3, -5, 1, -1, bark).box(-2, 0, 4, 0, 1, 7, bark);
  for (let i = 0; i < 9; i++) g.box(-s * (3 + i) - 1, 24 + i, 1, -s * (3 + i) + 1, 26 + i, 3, bark);
  return g;
}
export function tree(seed = 0) {
  const g = new Grid(-26, 0, -26, 25, 74, 25), s = seed % 2 ? -1 : 1;
  leaves(g, [[0, 46, 0, 19, 15], [s * 9, 57, -3, 13, 12], [-s * 12, 40, 6, 11, 9], [s * 3, 40, 12, 11, 8]], seed);
  return trunk(g, s);
}
// 葉を落とした木。幹から太い枝を分け、先へ行くほど細くする。輪郭の大きさは、葉のある木とそろえる
export function bare(seed = 0) {
  const g = new Grid(-26, 0, -26, 25, 74, 25), s = seed % 2 ? -1 : 1;
  const limb = (x, y, z, turn, rise, n, fat, k) => {
    for (let i = 0; i < n; i++) {
      x += Math.cos(turn) * Math.cos(rise); y += Math.sin(rise); z += Math.sin(turn) * Math.cos(rise);
      const a = Math.round(x), b = Math.round(y), c = Math.round(z); g.box(a, b, c, a + fat - 1, b + fat - 1, c + fat - 1, fat > 1 ? `leather:${(i >> 2) & 1 ? 1.15 : 1}` : "leather:1.5");
    }
    if (k) for (const e of k > 1 ? [-1, 0, 1] : [-1, 1]) { const h = hash(Math.round(x * 3) + e, Math.round(z * 3), seed + k); limb(x, y, z, turn + e * 0.8 + (h - 0.5) * 0.7, Math.min(1.3, rise + (h - 0.35) * 0.6), Math.round(n * 0.62), Math.max(1, fat - 1), k - 1); }
  };
  limb(-s * 11, 32, 2, s > 0 ? Math.PI : 0, 0.9, 9, 2, 1);
  for (let i = 0; i < 6; i++) limb(i > 3 ? s * 2 : 0, 25 + i * 3.4, 0, i * 2.4 + seed, 0.45 + i * 0.15, 14 - (i >> 1), i < 5 ? 3 : 2, 2);
  return trunk(g, s);
}
// 地中海の港に多い糸杉
export function cypress(seed = 3) {
  const g = new Grid(-12, 0, -12, 11, 102, 11);
  leaves(g, [[0, 40, 0, 11, 36], [1, 60, 0, 8.5, 40]], seed, "green", 2);
  return g.box(-3, 0, -3, 2, 9, 2, bark).box(-4, 0, -4, 3, 1, 3, bark);
}
export function hedge(n = 32, seed = 1) {
  const g = new Grid(0, 0, -7, n - 1, 22, 6);
  g.box(0, 0, -6, n - 1, 17, 5, (x, y, z) => { const a = hash(x >> 2, y >> 2, (z >> 2) + seed), t = hash(x >> 1, y >> 1, z + seed); return `grass:${q(0.6 + y * 0.075 + a * 0.6 + (t > 0.85 ? 0.5 : 0))}`; });
  for (let x = 0; x < n; x++) for (let z = -7; z < 7; z++) { const a = hash(x >> 2, z >> 2, seed + 5); if (a > 0.6 && z > -7 && z < 6) g.box(x, 18, z, x, a > 0.82 ? 19 : 18, z, `grass:${2 + (a > 0.75 ? 0.5 : 0.25)}`); if ((z === -7 || z === 6)) for (let y = 3; y < 16; y++) if (hash(x >> 2, y >> 2, seed + z) > 0.68) g.set(x, y, z, `grass:${q(0.9 + y * 0.09)}`); }
  return g;
}
export function lamp() {
  const g = new Grid(-8, 0, -8, 7, 62, 7);
  g.box(-5, 0, -5, 4, 3, 4, (x, y) => `stone:${y === 3 ? 2.75 : 1.75}`).box(-3, 4, -3, 2, 8, 2, "slate:1.25").box(-4, 9, -4, 3, 10, 3, "slate:2.25").box(-2, 11, -2, 1, 39, 1, (x, y) => `slate:${x === -2 ? 1.75 : 1}`);
  for (const y of [21, 34]) g.box(-3, y, -3, 2, y + 1, 2, "gold:1");
  g.box(-8, 37, -1, 7, 38, 0, "slate:1.5").box(-8, 35, -1, -7, 36, 0, "slate:1.5").box(6, 35, -1, 7, 36, 0, "slate:1.5");
  g.box(-4, 40, -4, 3, 41, 3, "slate:2").box(-3, 42, -3, 2, 51, 2, (x, y) => `glow:${y > 49 || y < 44 ? 0.75 : 1.75}`);
  for (const x of [-4, 3]) for (const z of [-4, 3]) g.box(x, 42, z, x, 51, z, "slate:0.75");
  return g.box(-6, 52, -6, 5, 53, 5, (x, y) => `slate:${y === 53 ? 2.5 : 1}`).box(-4, 54, -4, 3, 55, 3, "slate:1.75").box(-2, 56, -2, 1, 57, 1, "slate:2.25").box(-1, 58, -1, 0, 60, 0, "gold:2");
}
export function sign() {
  const g = new Grid(-14, 0, -5, 15, 42, 6);
  g.box(-2, 0, -2, 1, 38, 1, (x, y) => `timber:${x === -2 ? 1.75 : y % 11 === 5 ? 0.75 : 1.15}`).box(-3, 39, -3, 2, 40, 2, "timber:2.25");
  const arm = (y, x0, x1, tip, c) => { for (let x = x0; x <= x1; x++) for (let b = 0; b < 8; b++) { const e = tip > 0 ? x1 - x : x - x0; if (e < 4 && Math.abs(b - 3.5) > e + 0.5) continue; g.box(x, y + b, 2, x, y + b, 3, `timber:${b === 7 ? 2.75 : b === 0 ? 1.25 : 2.15}`); if (b > 2 && b < 5 && e > 5 && mod(x, 7) < 5) g.set(x, y + b, 4, c); } };
  arm(27, -8, 14, 1, "timber:0.5"); arm(17, -13, 8, -1, "sea:1");
  return g.box(-5, 0, 2, -3, 1, 4, "slate:2").box(2, 0, -4, 5, 2, -1, "slate:2.5");
}
const PETALS = [["gold:2", "cream:3"], ["red:3", "gold:2"], ["violet:1", "cream:3"], ["cream:3", "gold:2"]];
export function flowers(seed = 0, { n = 9, petals: C = PETALS } = {}) {
  const g = new Grid(-10, 0, -8, 9, 14, 8);
  for (let i = 0; i < n; i++) { const x = -8 + Math.floor(hash(i, seed) * 16), z = -6 + Math.floor(hash(i, seed, 2) * 12), h = 2 + Math.floor(hash(i, seed, 3) * 7);
    g.box(x, 0, z, x, h, z, "grass:1").box(x - 1, 0, z, x + 1, h >> 1, z, `grass:${1.25 + (i % 3) * 0.4}`);
    if (h > 3) { const [a, b] = C[(i + seed) % 4]; g.box(x - 1, h, z, x + 1, h, z, a).box(x, h, z - 1, x, h, z + 1, a).set(x, h + 1, z, b); } }
  return g;
}
export function rock(seed = 0) {
  // 斜めに切った面を持つ塊を 3 つ寄せる。上の面だけ明るく、北側に苔
  const g = new Grid(-14, 0, -11, 14, 18, 11);
  for (const [cx, cz, w, d, h, lx, lz] of [[-3, -2, 9, 7, 14, 0.35, -0.2], [6, 2, 7, 6, 8, -0.3, 0.25], [-9, 5, 4, 4, 5, 0.2, 0.3]])
    for (let i = -14; i <= 14; i++) for (let k = -11; k <= 11; k++) {
      // 3 マスの塊で削り、面を大きく見せる
      const x = Math.floor(i / 3) * 3 + 1, z = Math.floor(k / 3) * 3 + 1, a = Math.abs(x - cx) / w, b = Math.abs(z - cz) / d;
      if (a > 1 || b > 1 || a + b > 1.45) continue;
      const top = Math.max(1, 2 * Math.round(Math.min(h, h + (x - cx) * lx + (z - cz) * lz, (1.62 - a - b) * h * 1.25) / 2));
      for (let y = 0; y <= top; y++) g.set(i, y, k, y === top && hash(x >> 2, z >> 2, seed + 7) > 0.7 && z < cz + 2 ? "grass:1.75" : `slate:${q(y === top ? 2.6 : 1.25 + y / h * 0.6 + (hash((x + y) >> 2, z >> 2, seed) - 0.5) * 0.4)}`);
    }
  return g;
}
