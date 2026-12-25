// まだ地図がない建物の中の見本。広さ・間取り・家具の並びは、どれも仮。1 マス = 23 ボクセル。
// 手前の壁は作らず、背を向けた壁は隠す（rooms.js と同じ）。
import * as THREE from "three";
import { Grid, solidify, hash, many } from "./grid.js";
import { q, mod, planks, plaster, lime, iron } from "./kit.js";
import { compass } from "./ground.js";
import { label, materials } from "./extras.js";
import { text as sheet, font } from "./news.js";
import { T, add, base, floor, wall, doorway, lampOn, wood } from "./rooms.js";
import * as F from "./furniture.js";
import * as K from "./fittings.js";
import * as Port from "./harbor.js";

const put = (r, g, x, y, ry = 0, h = 0) => add(r.g, g.isObject3D ? g : solidify(g), x * T, h, y * T, ry);
// 壁の塗り。low は腰壁、mat は上の漆喰、H は壁の高さ
export const dress = (mat, low, trim, H, s, dado = 20) => (u, y) => (y < dado ? low(u, y) : y < dado + 2 ? trim : y > H - 6 ? (y === H - 5 ? "gold:1.25" : "lime:2.5") : plaster(mat, s)(u, y + 40));
export const three = (r, W, D, skin, H, win, { n = [], e = [], w = [] } = {}) => [wall(r, "N", 0, T, W * T, skin, { h: H, windows: n.map(x => [Math.round(x * T), ...win]) }), wall(r, "E", W * T, T, (D - 1) * T, skin, { h: H, windows: e.map(x => [Math.round(x * T), ...win]) }), wall(r, "W", 0, D * T, (D - 1) * T, skin, { h: H, windows: w.map(x => [Math.round(x * T), ...win]) })];
const slate = (a, b, seed) => (x, z) => { const m = Math.floor(x / 23), n = Math.floor(z / 23); return mod(x, 23) === 0 || mod(z, 23) === 0 ? "lime:1.25" : (m + n) & 1 ? `${a}:${q(1.75 + hash(x >> 3, z >> 3, seed) * 0.4)}` : `${b}:${q(2 + hash(x >> 3, z >> 3, seed + 1) * 0.35)}`; };
const text = (to, lines, w, h, x, y, z, o) => { const m = label(lines, w, h, o); m.position.set(x, y, z); to.add(m); return m; };
// 列をそろえた表。cols は [左からの割合, 揃え]
const table = (to, rows, cols, w, h, x, y, z, { bg = "#20382c", ink = "#f6f0e2", head = "#f2c14e", size = 60 } = {}) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: sheet(w * 12, h * 12, c => { c.fillStyle = bg; c.fillRect(0, 0, w * 12, h * 12); c.textBaseline = "middle"; c.font = font(700, size); rows.forEach((row, j) => { c.fillStyle = j ? ink : head; row.forEach((s, i) => { c.textAlign = cols[i][1]; c.fillText(s, w * 12 * cols[i][0], h * 12 * ((j + 0.55) / rows.length)); }); }); }) })); m.position.set(x, y, z); to.add(m); return m;
};
const chairs = (r, c, list) => r.g.add(many(solidify(F.chair(c)), list.map(([x, y, a]) => [x * T, 0, y * T, a, 1])));

// 市場・商館。壁ぎわの 4 つの売り台が、通貨で買える物。真ん中が取引所の窓口と、交易品を量る天秤。両側に交易品の見本を積む
export function market() {
  const W = 16, D = 9, H = 80, r = base(W, D, "市場・商館"), s = dress("ochre", (u, y) => lime(u, y, 4, 1.75), "red:1.75", H, 3), mid = [8 * T, 5.9 * T]; r.h = H;
  const stone = slate("rope", "lime", 3); floor(r.g, [[0, 1, W, D - 1]], (x, z) => { const d = Math.hypot(x + 0.5 - mid[0], z + 0.5 - mid[1]); return d < 40 ? (d > 37 ? "red:1.5" : d > 34 ? "lime:2.5" : `stone:${q(2 + (hash(Math.floor((Math.atan2(z - mid[1], x - mid[0]) * 8) / Math.PI), Math.floor(d / 9)) - 0.5) * 0.6)}`) : stone(x, z); });
  const [n, e, w] = three(r, W, D, s, H, [36, 18, 28], { e: [1.6, 4, 6.4], w: [1.6, 4, 6.4] });
  add(n, solidify(K.boardFrame(52, 38)), 8 * T, 25, 1); table(n, [["交易品", "今日", "きのう"], ["木材", "12", "10"], ["石材", "8", "9"], ["帆布", "15", "15"], ["香料", "31", "27"]], [[0.07, "left"], [0.62, "right"], [0.94, "right"]], 96, 33, 8 * T, 45.5, 4.2);
  for (const x of [5.45, 10.55]) { put(r, K.column(76), x, 1.4); } for (const [o, a, b] of [[e, "sea", "gold"], [w, "gold", "red"]]) { add(o, solidify(F.banner(a, 40)), Math.round(2.8 * T), 26, 1); add(o, solidify(F.banner(b, 40)), Math.round(5.2 * T), 26, 1); lampOn(r, o, Math.round(7.5 * T), 34); lampOn(r, o, Math.round(0.5 * T), 34); }
  put(r, F.counter(38, "red"), 8, 2.8); put(r, K.balance(), 8, 5.9);
  [["frame", ["red:2", "cream:3"], 1.6], ["paper", ["green:2", "cream:3"], 4.15], ["stamp", ["sea:2", "cream:3"], 11.85], ["tale", ["plum:2", "cream:3"], 14.4]].forEach(([k, c, x]) => put(r, K.vendor(k, c), x, 1.95));
  // 交易品の見本。品ごとに敷物を分ける
  for (const [x, y, c, o] of [[2.3, 4.9, "green", materials()], [2.3, 7.5, "red", K.sacks(0)], [13.7, 4.9, "sea", K.bolts()], [13.7, 7.5, "red", Port.cargo(1)]]) { put(r, F.rug(32, 20, c), x, y); put(r, o, x, y, 0, 1); } put(r, K.sacks(1), 14.8, 7.7, 0.3, 1);
  doorway(r, 8, D); r.lights.push([3 * T, 60, 5 * T, 1], [13 * T, 60, 5 * T, 1], [8 * T, 60, 6 * T, 0.8]); r.people = [[8, 1.95, 0], [4.2, 3.7, 3], [11.4, 3.8, 3.4], [6.1, 7.6, 2.4]]; return r;
}
// 図書館。奥の壁いっぱいの本棚と、町の年代記・魚の図鑑
export function library() {
  const W = 16, D = 11, H = 94, r = base(W, D, "図書館"), s = dress("sage", planks, "gold:1.75", H, 6); r.h = H;
  floor(r.g, [[0, 1, W, D - 1]], wood);
  const [n, e, w] = three(r, W, D, s, H, [34, 20, 42], { e: [2.2, 5, 7.8], w: [2.2, 5, 7.8] });
  [0.35, 5.35, 10.65].forEach((x, i) => add(n, solidify(F.shelf(115, 5, "book", { seed: i * 7 + 2, step: 15, y0: 2 })), Math.round(x * T), 0, 1));
  put(r, K.ladder(66), 3.6, 1.48); put(r, K.ladder(66), 12.9, 1.48);
  const cs = [0, 1].map(k => solidify(F.shelf(72, 3, "book", { seed: 20 + k * 5, step: 13, y0: 2 })));
  for (const [x, y] of [[0.8, 4.4], [12.1, 4.4], [0.8, 7.2]]) { add(r.g, cs[0].clone(), x * T, 0, y * T); add(r.g, cs[1].clone(), x * T + 72, 0, y * T, Math.PI); }
  // 小ネタの棚。まだ買われていない段は布で伏せる（PLAN.md）
  add(r.g, solidify(K.veiled(72, 2, 4)), 12.1 * T, 0, 7.2 * T); add(r.g, cs[1].clone(), 12.1 * T + 72, 0, 7.2 * T, Math.PI); text(r.g, ["小ネタ"], 20, 7, 12.1 * T + 36, 45, 7.2 * T + 5, { bg: "#5c3e31", ink: "#f2c14e", size: 62 });
  put(r, F.rug(76, 62, "green"), 8, 7); for (const y of [5.4, 8.3]) { put(r, K.longTable(44, 13, { seed: y | 0 }), 8, y); chairs(r, "green", [6.8, 8, 9.2].flatMap(x => [[x, y - 0.95, 0], [x, y + 0.95, Math.PI]])); r.fire.push([r.g, 7.05 * T, 24, y * T], [r.g, 8.95 * T, 24, y * T]); }
  put(r, K.lectern(), 8, 2.9); put(r, K.globe(10), 5.6, 3); put(r, K.globe(7), 10.4, 3);
  for (const u of [83, 147]) { lampOn(r, e, u, 36); lampOn(r, w, u, 36); } put(r, F.plant(1), 0.7, 10.3); put(r, F.plant(3), 15.3, 10.3);
  text(n, ["街の歴史"], 30, 8, 8 * T, 86, 11, { bg: "#5c3e31", ink: "#f2c14e", size: 66 }); text(n, ["魚の図鑑"], 30, 8, 13.2 * T, 86, 11, { bg: "#5c3e31", ink: "#f2c14e", size: 66 });
  doorway(r, 8, D); r.lights.push([4 * T, 60, 4 * T, 0.9], [12 * T, 60, 4 * T, 0.9], [8 * T, 60, 9 * T, 0.9]); r.people = [[8, 2.2, 0], [4.9, 6.2, 2.5], [11.4, 9.3, -2.4], [3.4, 9.6, 0.5]]; return r;
}
// 学舎。勉強会の部屋。黒板と教壇、2 人掛けの机、天球儀
export function school() {
  const W = 12, D = 10, H = 74, r = base(W, D, "学舎"), s = dress("ochre", planks, "green:2", H, 9); r.h = H;
  floor(r.g, [[0, 1, W, D - 1]], wood);
  const [n, e, w] = three(r, W, D, s, H, [28, 26, 34], { e: [2.2, 6.6], w: [2.2, 6.6] });
  add(n, solidify(K.boardFrame(58, 34)), 6 * T, 22, 1); text(n, ["きょうの勉強会", "潮の満ち引きを、三日つけてみる", "つぎの集まり　鐘が六つ"], 108, 29, 6 * T, 40.5, 4.2, { bg: "#20382c", ink: "#f6f0e2", size: 74 });
  add(n, solidify(F.chart(44, 32)), Math.round(9.6 * T), 26, 1); add(n, solidify(F.shelf(44, 4, "book", { seed: 3, step: 13, y0: 2 })), Math.round(0.4 * T), 0, 1); lampOn(r, n, Math.round(2.8 * T), 38); lampOn(r, n, Math.round(9.2 * T), 38); lampOn(r, e, 102, 34); lampOn(r, w, 102, 34);
  g1(r, 6, 2.2); put(r, F.counter(24, "green"), 6.9, 2.7); put(r, K.globe(8), 8.6, 3.2); const o = orrery(r, 10.35, 3.55, 3);
  const ds = [0, 1, 2, 3].map(k => solidify(K.schoolDesk(k))), rows = [5, 6.95, 8.9], cols = [2.1, 6, 9.9]; rows.forEach((y, j) => cols.forEach((x, i) => { add(r.g, ds[(i * 2 + j) % 4].clone(), x * T, 0, y * T); })); chairs(r, "green", rows.flatMap(y => cols.flatMap(x => [[x - 0.55, y + 0.78, Math.PI], [x + 0.55, y + 0.78, Math.PI]])));
  add(w, solidify(F.banner("green", 34)), 132, 24, 1); put(r, F.plant(1), 0.6, 3.1);
  doorway(r, 4.05, D); r.ticks = [o]; r.lights.push([3 * T, 56, 5 * T, 1], [9 * T, 56, 5 * T, 1]); r.people = [[4.3, 2.3, 0.3], [4, 6, 2.6], [8, 7.6, -2.7], [4.1, 8.2, 2.9]]; return r;
}
// 教壇
const g1 = (r, x, y) => { const g = new Grid(-70, 0, -24, 69, 3, 34); g.box(-70, 0, -24, 69, 3, 33, (a, b, z) => (b === 3 ? (mod(z, 7) === 0 ? "timber:1.25" : "timber:2") : "timber:1")); add(r.g, solidify(g), x * T, -2, y * T); };
function orrery(r, x, y, n = 4) {
  const o = new THREE.Group(); o.add(solidify(K.orreryBase())); const arms = [[14, 3, "hide", 0], [22, 4, "sea", 1], [32, 5, "red", 0], [42, 6, "gold", 1]].slice(0, n).map(([l, k, c, m], i) => { const a = solidify(K.orreryArm(l, k, c, m)); a.position.y = 36 + i * 3 - (i > 1 ? 14 : 0); o.add(a); return a; });
  put(r, o, x, y); return t => arms.forEach((a, i) => { a.rotation.y = i * 1.9 + t * (0.5 - i * 0.1); });
}
// 評議会の館。段々の席が、真ん中の演壇を囲む
export function council() {
  const W = 17, D = 13, H = 100, r = base(W, D, "評議会の館"), s = dress("lime", (u, y) => lime(u, y, 5, 2), "red:1.75", H, 5, 26); r.h = H;
  const c = compass(8.5 * T, 9.2 * T, 46); floor(r.g, [[0, 1, W, D - 1]], (x, z) => c(x, z) ?? slate("mist", "lime", 5)(x, z));
  const [n, e, w] = three(r, W, D, s, H, [44, 20, 40], { n: [1.9, 15.1], e: [3, 8.6], w: [3.4, 9] });
  put(r, K.tiers(170, 4), 8.5, 9.2);
  ["red", "sea", "gold", "green"].forEach((b, i) => add(n, solidify(F.banner(b, 44)), Math.round([3.25, 7, 10, 13.75][i] * T), 44, 1));
  // 称号と順位を掲げる板（WORLD_CONCEPT.md）。名前は見本
  for (const [u, rows] of [[5.1, [["称号", ""], ["一番星", "octocat"], ["鐘の守", "hubot"], ["筆まめ", "monalisa"]]], [11.9, [["順位", ""], ["一", "monalisa"], ["二", "octocat"], ["三", "hubot"]]]]) { add(n, solidify(K.plaque(29, 34)), Math.round(u * T), 46, 1); table(n, rows, [[0.05, "left"], [0.95, "right"]], 56, 32, Math.round(u * T), 65.5, 4.2, { bg: "#2f3b50", size: 72 }); }
  { const g = new Grid(-20, 0, -20, 20, 40, 4); for (let x = -18; x < 18; x++) for (let y = 0; y < 36; y++) { const d = Math.hypot(x + 0.5, y - 17.5); if (d < 17.5) g.box(x, y, 0, x, y, 1, d > 15 ? "gold:2.25" : d > 13 ? "sea:1" : Math.abs(x + 0.5) < 1.5 || Math.abs(y - 17.5) < 1.5 || Math.abs(Math.abs(x + 0.5) - Math.abs(y - 17.5)) < 1.2 ? "gold:2" : "red:1.75"); } add(n, solidify(g), 8.5 * T, 52, 2); }
  for (const u of [134, 262]) { lampOn(r, e, u, 40); lampOn(r, w, 276 - u + 8, 40); } for (const x of [0.75, 16.25]) for (const y of [2, 11.8]) put(r, K.column(96), x, y);
  put(r, K.lectern(), 8.5, 9, Math.PI); put(r, K.longTable(26, 10, { cloth: "red", lamps: 2 }), 4.7, 11.2); r.fire.push([r.g, 4.1 * T, 24, 11.2 * T], [r.g, 5.3 * T, 24, 11.2 * T]); chairs(r, "red", [[4, 12, Math.PI], [5.4, 12, Math.PI]]);
  r.lights.push([4.5 * T, 74, 5 * T, 1.1], [12.5 * T, 74, 5 * T, 1.1], [8.5 * T, 60, 10 * T, 0.8]); r.people = [[8.5, 9.75, 3.14], [6.4, 10.4, 2.6], [10.8, 10.2, -2.6], [12.3, 11.7, -2.2]]; doorway(r, 8.5, D); return r;
}
// 総督府。町の模型を囲んで、次に建てる物を決める部屋
export function palace() {
  const W = 14, D = 11, H = 90, r = base(W, D, "総督府"), dia = (u, y) => { const a = mod(u + y, 16), c = mod(u - y, 16); return a < 2 || c < 2 ? "rose:1.5" : "rose:2.25"; }, s = (u, y) => (y < 26 ? planks(u, y) : y < 28 ? "gold:1.75" : y > H - 6 ? (y === H - 5 ? "gold:1.25" : "lime:2.5") : dia(u, y)); r.h = H;
  floor(r.g, [[0, 1, W, D - 1]], slate("stone", "lime", 8));
  const [n, e, w] = three(r, W, D, s, H, [38, 20, 36], { n: [1.8, 12.2], e: [2.4, 7.6], w: [2.4, 7.6] });
  add(n, solidify(F.chart(104, 44)), Math.round(7 * T) - 52, 32, 1); for (const u of [3.6, 10.4]) add(n, solidify(F.banner("red", 46)), Math.round(u * T), 30, 1); for (const u of [2.8, 11.2]) lampOn(r, n, Math.round(u * T), 40); lampOn(r, e, 115, 40); lampOn(r, w, 115, 40);
  add(w, solidify(F.shelf(60, 3, "book", { seed: 9, step: 14, y0: 2, accent: "red" })), 85, 0, 1);
  add(e, solidify(F.shelf(60, 3, "ware", { seed: 5, step: 14, y0: 2, accent: "gold" })), 85, 0, 1);
  put(r, F.rug(66, 74, "red"), 7, 6.4); put(r, F.counter(34, "red"), 7, 2.9); put(r, K.townModel(), 7, 6.9); chairs(r, "red", [[7, 2.05, 0]]);
  for (const x of [3, 11]) put(r, K.column(86), x, 3.4); put(r, K.globe(11), 10, 2.9); [[2.1, 5.2, 0], [2.1, 7.4, 1], [12.1, 6.4, 2]].forEach(([x, y, i]) => put(r, K.plinth(i), x, y)); put(r, F.plant(2), 0.8, 10.3); put(r, F.plant(0), 13.2, 10.3);
  doorway(r, 7, D); r.lights.push([4 * T, 64, 5 * T, 1], [10 * T, 64, 5 * T, 1], [7 * T, 60, 9 * T, 0.7]); r.people = [[4.6, 6.6, 1.5], [9.4, 7.3, -1.6], [6.4, 8.9, 3.0], [8.1, 5.2, -0.2]]; return r;
}

// 円い部屋。壁を弧に分け、見る側の弧だけを隠す。R はマスでの半径
export function round(name, R, H, skin, ground, { segs = 14, glass } = {}) {
  const r = base(R * 2 + 1, R * 2 + 1, name), px = R * T, c = r.w / 2, N = Math.ceil(px) + 9; r.h = H;
  const g = new Grid(-N, -5, -N, N, 0, N); for (let x = -N; x < N; x++) for (let z = -N; z < N; z++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < px + 8) g.box(x, -5, z, x, d < px + 0.5 ? -1 : 0, z, "lime:1.25").set(x, 0, z, d < px ? ground(x, z, d) : "lime:2.5"); } add(r.g, solidify(g), c, -1, c);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2, m = (a0 + a1) / 2; let b = [1e9, 1e9, -1e9, -1e9]; for (const a of [a0, m, a1]) for (const d of [px - 1, px + 10]) { const x = Math.sin(a) * d, z = Math.cos(a) * d; b = [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)]; }
    if (Math.cos(m) > 0.97) continue; // 手前は出入り口として開ける
    const w = new Grid(Math.floor(b[0]) - 2, 0, Math.floor(b[1]) - 2, Math.ceil(b[2]) + 2, H, Math.ceil(b[3]) + 2);
    for (let x = w.min[0]; x < w.min[0] + w.size[0]; x++) for (let z = w.min[2]; z < w.min[2] + w.size[2]; z++) { const d = Math.hypot(x + 0.5, z + 0.5), a = mod(Math.atan2(x + 0.5, z + 0.5), Math.PI * 2); if (d < px || d > px + 8 || a < a0 || a >= a1) continue; const u = Math.floor((a - a0) * px), W = Math.floor((a1 - a0) * px); for (let y = 0; y <= H; y++) { const gl = glass?.(u, y, W, i); if (gl === true && d > px + 4) w.set(x, y, z, mod(y, 14) === 0 || u === W >> 1 ? iron : "pane:2"); else if (gl !== true) w.set(x, y, z, y === H ? "lime:2.5" : d < px + 1.5 ? skin(Math.floor(a * px), y) : "lime:1.25"); } }
    const o = new THREE.Group(); o.add(solidify(w)); add(r.g, o, c, 0, c); r.walls.push({ o, n: [-Math.sin(m), -Math.cos(m)], a: m });
  }
  const at = (a, d) => [c / T + (Math.sin(a) * d) / T, c / T + (Math.cos(a) * d) / T]; return Object.assign(r, { c: c / T, px, at });
}
// 弧の壁に物を掛ける。掛けた壁が隠れると一緒に消える
const hang = (r, i, obj, y, off = 1) => { const w = r.walls[i]; add(w.o, obj.isObject3D ? obj : solidify(obj), Math.sin(w.a) * (r.px - off), y, Math.cos(w.a) * (r.px - off), w.a + Math.PI); return w.o; };
const ringLamp = (r, i, y) => { const w = r.walls[i]; hang(r, i, F.wallLamp(), y); r.fire.push([w.o, Math.sin(w.a) * (r.px - 9), y + 6, Math.cos(w.a) * (r.px - 9)]); };
// 星見の塔。望遠鏡と天球儀
export function observatory() {
  const H = 92, star = (u, y) => (y < 20 ? planks(u, y) : y < 22 ? "gold:1.75" : y > H - 6 ? "gold:1.5" : hash(u >> 1, y >> 1, 5) > 0.985 ? "gold:2.75" : hash(u, y, 6) > 0.994 ? "cream:3" : `navy:${q(1.5 + (hash(u >> 3, y >> 3, 7) - 0.5) * 0.4)}`);
  const r = round("星見の塔", 4.6, H, star, (x, z, d) => { const a = Math.atan2(z + 0.5, x + 0.5); return d > 100 ? "gold:1.5" : d > 92 ? "navy:1.5" : Math.abs(d - 68) < 1 || (d > 68 && mod((a * 6) / Math.PI, 1) < 0.035) ? "gold:1.75" : `navy:${q(2 + (hash(x >> 3, z >> 3, 9) - 0.5) * 0.5)}`; }, { glass: (u, y, W, i) => i % 3 === 1 && y > 34 && y < 74 && Math.abs(u - W / 2) < 11 && (y < 63 || (u - W / 2) ** 2 + (y - 63) ** 2 < 121) });
  put(r, K.telescope(), r.c, r.c - 0.5, 0.5); const o = orrery(r, r.c + 2.5, r.c + 1.3, 3); const [tx, ty] = r.at(-1.25, 70); put(r, K.longTable(22, 11, { cloth: "sea", lamps: 1 }), tx, ty, 0.35); r.fire.push([r.g, tx * T, 24, ty * T]);
  // 弧の番号は、正面の出入り口から時計と逆の順。0・3・6・9 は窓
  for (const i of [2, 5, 8, 11]) ringLamp(r, i, 38); for (const i of [1, 7]) hang(r, i, F.shelf(34, 4, "book", { seed: i, step: 13, y0: 2 }), 0, 2).children.at(-1).translateX(-17); for (const i of [4, 10]) hang(r, i, F.chart(40, 30), 34, 1).children.at(-1).translateX(-20);
  r.ticks = [o]; r.lights.push([r.w * 0.27, 66, r.w * 0.42, 0.9], [r.w * 0.76, 62, r.w * 0.5, 0.8]); r.people = [[r.c + 0.9, r.c + 1.5, 3.5], [r.c - 1.3, r.c + 2.7, 2.6], [r.c - 1.7, r.c + 0.2, -1.9], [r.c + 1.6, r.c - 2.4, -0.7]]; return r;
}
// 灯台の灯室。回る硝子の玉と、航路を引く卓
export function lighthouse() {
  const H = 84, r = round("灯台の灯室", 3.9, H, (u, y) => (y < 26 ? (mod(u, 9) === 0 ? "red:1.25" : "red:1.9") : y < 28 ? "gold:1.75" : y > H - 6 ? "lime:2.75" : lime(u, y, 7, 2.2)), (x, z, d) => (d > 84 ? "slate:1" : Math.abs(d - 46) < 1.5 ? "gold:1.5" : mod(Math.floor(d / 9) + Math.floor((Math.atan2(z, x) * 8) / Math.PI), 2) ? "slate:2.25" : "slate:2.6"), { glass: (u, y, W) => y > 31 && y < 76 && u > 4 && u < W - 4 });
  const L = put(r, K.lens(), r.c, r.c); const [x, y] = r.at(-0.95, 66); put(r, K.routeTable(), x, y, 0.5); const [x2, y2] = r.at(2.2, 72); put(r, K.jars(), x2, y2, 0.6); const [x3, y3] = r.at(1.1, 68); put(r, K.globe(8), x3, y3);
  r.ticks = [t => { L.rotation.y = t * 0.4; }]; r.fire.push([r.g, r.w / 2, 46, r.w / 2], [r.g, x * T, 24, y * T]); r.lights.push([r.w / 2, 46, r.w / 2, 2, 1]); r.people = [[r.c - 1.2, r.c + 2.6, 2.7], [r.c + 1.8, r.c + 2.1, -2.4], [r.c + 1.7, r.c - 1.9, -0.5], [r.c - 2.5, r.c - 0.9, 1.4]]; return r;
}

export const rooms = ({ room }) => ({
  market: ["市場・商館", () => room(market())], library: ["図書館", () => room(library())], school: ["学舎", () => room(school())], council: ["評議会の館", () => room(council())],
  palace: ["総督府", () => room(palace())], observatory: ["星見の塔", () => room(observatory())], lighthouse: ["灯台の灯室", () => room(lighthouse())],
});
