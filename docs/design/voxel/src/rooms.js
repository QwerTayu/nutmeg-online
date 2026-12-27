// 建物の中。マスの並びは、案内所と酒場は assets/maps/、工房は shared/src/town-map.ts の workshopLayout と同じ。
// 見る向きに背を向けた壁は隠す（inside.js）。手前（入り口側）の壁は、回して見たときだけ出る。家具は、地図で歩けないマスか、壁の中にだけ置く。
import * as THREE from "three";
import { Grid, solidify, hash, many } from "./grid.js";
import { q, mod, side, opening, planks, plaster, lime } from "./kit.js";
import { paint } from "./ground.js";
import { text, font } from "./news.js";
import * as F from "./furniture.js";

const T = 23, WALL = 62;
const add = (to, o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; to.add(o); return o; };
const wood = (x, z) => paint.f(x, z) ?? "timber:0.75";
const tiles = (x, z) => (mod(x, 23) === 0 || mod(z, 23) === 0 ? "lime:1" : (Math.floor(x / 23) + Math.floor(z / 23)) & 1 ? `mist:${q(1.25 + hash(x >> 3, z >> 3) * 0.3)}` : `lime:${q(2 + hash(x >> 3, z >> 3, 2) * 0.3)}`);

// 床。rect は [左, 上, 幅, 奥行き] のマスの並び
function floor(to, rects, f) {
  for (const [x, y, a, d] of rects) { const w = Math.round(a * T) / T; const g = new Grid(0, -5, 0, w * T - 1, 0, d * T - 1); g.box(0, -5, 0, w * T - 1, -1, d * T - 1, "timber:0.5").box(0, 0, 0, w * T - 1, 0, d * T - 1, (a, _, b) => f(a + x * T, b + y * T)); add(to, solidify(g), x * T, -1, y * T); }
}
// 壁の塗り。腰の板と、上の漆喰、間の見切り
const skins = {
  tavern: s => (u, y) => (y < 22 ? (y === 21 ? "slate:2.5" : lime(u, y, s, 1.75).replace("lime", "stone")) : y < 24 ? "timber:1.75" : mod(u, 46) < 4 ? `timber:${mod(u, 46) === 0 ? 0.5 : 1.25}` : y > 57 ? "timber:1.25" : plaster("ochre", s)(u, y + 40)),
  office: s => (u, y) => (y < 20 ? (mod(u, 8) === 0 ? "sea:0.25" : "sea:1") : y < 22 ? "sea:1.75" : y > 57 ? "lime:2.5" : plaster("lime", s)(u, y + 40)),
  shop: s => (u, y) => (y < 18 ? planks(u, y) : y < 20 ? "timber:2.25" : y > 57 ? "timber:1.5" : plaster("rose", s)(u, y + 40)),
  bench: s => (u, y) => (y < 18 ? planks(u, y) : y < 20 ? "timber:2.25" : y > 57 ? "timber:1.5" : plaster("mist", s)(u, y + 40)),
  gallery: s => (u, y) => (y < 18 ? planks(u, y) : y < 20 ? "gold:1.5" : y > 57 ? "timber:1.5" : plaster("sage", s)(u, y + 40)),
};
const glassMat = new THREE.MeshBasicMaterial({ color: "#8cc8e0" });
// 壁 1 枚。dir は部屋の中を向く向き。原点は、その壁を中から見て左の床の角
function wall(room, dir, x, z, len, skin, { windows = [], niches = [], door, h = WALL, cap = "lime:2.5", t = 9 } = {}) {
  const g = new Grid(-1, 0, -t, len, h + 1, 5), f = side(g, { x0: 0, x1: len - 1, z0: -t + 1, z1: 0 }, "S");
  g.box(0, 0, -t + 1, len - 1, h, 0, (u, y, d) => (y === h ? cap : d === 0 ? skin(u, y) : d === -t + 1 ? "lime:1.5" : "lime:1")).box(0, 0, 1, len - 1, 3, 1, "timber:0.75");
  for (const [a, b, c, e] of niches) g.cut(a, c, -t + 1, b, e, 1);
  // 戸口。下の段は、doorway の石の柱が収まる幅に切る
  if (door !== undefined) { opening(f, door, 0, { w: 24, h: 42, kind: "round", depth: t, rim: 4, inside: () => null }); g.cut(door - 16, 0, -t + 1, door + 15, 14, 1); }
  const o = new THREE.Group();
  for (const [u, y, w, hh] of windows) {
    opening(f, u, y, { w, h: hh, kind: "round", depth: t, rim: 2, inside: (a, b) => (a === 0 || mod(b, 9) === 8 ? "timber:1" : null) });
    f.box(u - w / 2 - 3, y - 2, 1, u + w / 2 + 2, y - 1, 4, (_, b) => `timber:${b === y - 1 ? 2.25 : 1}`);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w + 2, hh + 2), glassMat); p.position.set(u, y + hh / 2, -t + 0.05); o.add(p);
  }
  o.add(solidify(g)); add(room.g, o, x, 0, z, { S: 0, E: -Math.PI / 2, W: Math.PI / 2, N: Math.PI }[{ N: "S", E: "E", W: "W", S: "N" }[dir]]);
  room.walls.push({ o, n: { N: [0, 1], E: [-1, 0], W: [1, 0], S: [0, -1] }[dir] }); return o;
}
// 手前の壁。right は右の端、z は床の縁、exit は戸口の真ん中。戸口はマスの真ん中にあるので、ボクセルが柱とそろうように半分ずらす
const front = (room, right, z, len, exit, skin, windows) => wall(room, "S", right + 0.5, z, len, skin, { windows, door: right + 0.5 - exit });
// 低く切った仕切り。奥の部屋まで見通せるようにする
function divider(room, x, z0, z1, skin) {
  const g = new Grid(0, 0, z0, 9, 30, z1); g.box(0, 0, z0, 8, 28, z1, (a, y, b) => (y === 28 ? "timber:2.25" : y === 27 ? "timber:1.25" : a === 0 || a === 8 || b === z1 ? skin(b + 200, y) : "lime:1")); add(room.g, solidify(g), x - 4, 0, 0);
}
const base = (w, d, name) => ({ g: new THREE.Group(), walls: [], fire: [], lights: [], w: w * T, d: d * T, name });
const doorway = (room, x, d, step = true) => { // 手前の出口。手前の壁を消しているあいだも残る、敷居と短い石の柱
  const g = new Grid(-16, -4, -2, 16, 34, 12); if (step) g.box(-12, -4, 0, 11, -1, 11, (_, y) => `lime:${y === -1 ? 2.25 : 1.5}`); for (const s of [-16, 12]) g.box(s, -4, 0, s + 3, 14, 8, (_, y) => `lime:${y === 14 ? 2.75 : mod(y, 7) === 0 ? 1.25 : 2}`); add(room.g, solidify(g), x * T, 0, d * T);
  add(room.g, solidify(F.rug(13, 7, "red")), x * T, 0, d * T - 12);
};
const lampOn = (room, w, u, y) => { add(w, solidify(F.wallLamp()), u, y, 1); room.fire.push([w, u, y + 6, 8]); };

export function office() {
  const W = 7, D = 11, r = base(W, D, "港の案内所"), s = skins.office(4);
  floor(r.g, [[1, 1, 5, 9], [3, 10, 1, 1]], tiles);
  const n = wall(r, "N", T, T, 5 * T, s), e = wall(r, "E", 6 * T, T, 9 * T, s, { windows: [[62, 26, 18, 26], [146, 26, 18, 26]], niches: [[87, 121, 4, 46]] }), w = wall(r, "W", T, 10 * T, 9 * T, s, { windows: [[62, 26, 18, 26], [146, 26, 18, 26]], niches: [[87, 121, 4, 46]] });
  add(n, solidify(F.chart(74, 34)), 20, 24, 1); lampOn(r, n, 9, 30); lampOn(r, n, 106, 30);
  // 壁の厚みに収めた棚と、上陸した人の荷札の掛け具
  add(e, solidify(F.shelf(34, 3, "mail", { seed: 3, step: 13, y0: 4 })), 87, 0, -7); add(w, solidify(F.shelf(34, 3, "book", { seed: 5, step: 13, y0: 4 })), 87, 0, -7);
  lampOn(r, e, 24, 30); lampOn(r, w, 184, 30); add(e, solidify(F.banner("sea", 32)), 186, 24, 1); add(w, solidify(F.banner("sea", 32)), 24, 24, 1);
  // カウンター 3 マス。呼び鈴と宿帳
  const c = F.counter(34, "sea"); c.box(-2, 21, 3, 3, 21, 7, "gold:1.5").box(-1, 22, 4, 2, 24, 6, "gold:2.5"); add(r.g, solidify(c), 3.5 * T, 0, 3.5 * T);
  add(r.g, solidify(F.rug(24, 56, "sea")), 3.5 * T, 0, 6.8 * T); doorway(r, 3.5, 10, false);
  front(r, 6 * T, 10 * T, 5 * T, 3.5 * T, s, [[18, 28, 14, 22], [98, 28, 14, 22]]);
  r.lights.push([3.5 * T, 50, 3 * T, 1], [3.5 * T, 50, 7.5 * T, 0.7]); r.people = [[2.6, 5.4, 2.8], [4.3, 6.3, 3.6], [3.4, 2.5, 0], [4.6, 8.4, 0.4]]; return r;
}

// 丸テーブル。shared/src/tavern.ts の tables の写し
const TABLES = [[2, 6], [6, 7], [10, 6], [14, 7], [18, 7], [2, 11], [6, 12], [10, 11], [14, 12], [19, 12]];
export function tavern() {
  const W = 22, D = 15, r = base(W, D, "酒場"), s = skins.tavern(7), px = n => (n / 16) * T;
  floor(r.g, [[0, 2, 22, 13]], wood);
  const n = wall(r, "N", 0, 2 * T, W * T, s, { niches: [[29, 62, 0, 32]], windows: [[6.4, 0], [9.4, 0], [11.6, 0]].map(([x]) => [Math.round(x * T), 28, 20, 26]) }), e = wall(r, "E", W * T, 2 * T, 13 * T, s, { windows: [[60, 28, 18, 26], [226, 28, 18, 26]] }), w = wall(r, "W", 0, D * T, 13 * T, s, { windows: [[70, 28, 18, 26], [160, 28, 18, 26]] });
  add(n, solidify(F.fireplace()), 2 * T, 0, -13); r.lights.push([2 * T, 22, 2.5 * T, 1.3, 1]);
  add(n, solidify(F.shelf(200, 3, "bottle", { seed: 2, step: 14, y0: 14 })), Math.round(12.8 * T), 0, 1);
  add(e, solidify(F.roomDoor()), Math.round(6.9 * T), 0, 1);
  for (const u of [112, 190]) lampOn(r, e, u === 112 ? 118 : 200, 32); for (const u of [24, 116, 210, 276]) lampOn(r, w, u, 32); lampOn(r, n, 176, 32);
  add(r.g, solidify(F.rug(40, 21, "red")), px(36), 0, px(57)); add(r.g, solidify(F.piano()), px(137), 0, px(57)); add(r.g, solidify(F.stool()), 6.5 * T, 0, 3.6 * T);
  add(r.g, solidify(F.bar(208, 20, 43)), px(202), 0, px(40)); const st = solidify(F.stool()); r.g.add(many(st, Array.from({ length: 6 }, (_, i) => [px(228 + i * 20), 0, px(66), 0, 1])));
  const ts = [0, 1, 2, 3].map(k => solidify(F.roundTable(k))); ts.forEach((o, k) => r.g.add(many(o, TABLES.filter((_, i) => i % 4 === k).map(([x, y]) => [(x + 0.5) * T, 0, (y + 0.5) * T, k, 1]))));
  const seats = TABLES.flatMap(([x, y], k) => [0, 1, 2, 3].map(i => { const a = ((k * 30) % 90) * Math.PI / 180 + i * Math.PI / 2; return [(x + 0.5) * T + Math.sin(a) * 24, 0, (y + 0.5) * T - Math.cos(a) * 24, -a, 1]; }));
  r.g.add(many(solidify(F.chair("red")), seats)); TABLES.forEach(([x, y]) => r.fire.push([r.g, (x + 0.5) * T, 22, (y + 0.5) * T]));
  for (const [x, y, k] of [[0.55, 13.6, 0], [21.45, 6.5, 2]]) add(r.g, solidify(F.plant(k)), x * T, 0, y * T);
  const so = front(r, W * T, D * T, W * T, 11.5 * T, s, [60, 150, 334, 424].map(u => [u, 28, 18, 26])); for (const u of [105, 206, 278, 379]) lampOn(r, so, u, 32);
  doorway(r, 11.5, 15); r.lights.push([16.5 * T, 46, 5 * T, 1], [6 * T, 46, 9.5 * T, 0.9], [16 * T, 46, 10.5 * T, 0.9]);
  r.people = [[12.3, 9.3, 0.5], [8.4, 9.6, 0.3], [16.6, 5.6, 3.1], [4.4, 5.1, -0.3]]; return r;
}

export const deskCount = n => (Math.floor(n / 4) + 1) * 4;
export function workshop({ kind = "PJ", stage = 2, members = 5, color = "red" } = {}) {
  const seats = deskCount(members), vertical = seats <= 12, bench = vertical ? 6 : seats / 4 + 2, D = Math.max(5, vertical ? seats / 2 + 3 : 12), store = bench + 1, gallery = kind === "PJ" && stage >= 2, W = store + (gallery ? 11 : 5), top = D - 5;
  const r = base(W, D, kind === "PJ" ? "工房（店）" : "作業小屋"), sb = skins.bench(3), ss = kind === "PJ" ? skins.shop(5) : (u, y) => (y > 57 ? "timber:1.5" : planks(u, y)), sg = skins.gallery(6);
  floor(r.g, [[0, 1, bench, D - 1], [bench, top + 1, W - bench, 4], ...(top > 0 ? [[bench, 1, 16 / 23, top]] : [])], wood);
  // 作業場
  const n = wall(r, "N", 0, T, bench * T, sb, { windows: [[34, 28, 18, 24], [bench * T - 34, 28, 18, 24]] }), w = wall(r, "W", 0, D * T, (D - 1) * T, sb, { windows: [[(D - 1) * T * 0.3, 28, 18, 24], [(D - 1) * T * 0.7, 28, 18, 24]].map(a => a.map(Math.round)) });
  add(n, solidify(F.banner(color, 34)), (bench * T) / 2, 22, 1); lampOn(r, w, Math.round((D - 1) * T * 0.5), 32);
  const chairs = [], seat = (x, y, ry, k) => { add(r.g, solidify(F.desk(k, color)), (x + 0.5) * T, 0, (y + 0.5) * T, ry); r.fire.push([r.g, (x + 0.5) * T, 24, (y + 0.5) * T]); };
  // 机は背中合わせ、座る側が外を向く
  if (vertical) for (let y = 2; y < D - 1; y++) { seat(2, y, -Math.PI / 2, y); seat(3, y, Math.PI / 2, y + 5); chairs.push([1.35 * T, 0, (y + 0.5) * T, Math.PI / 2, 1], [4.65 * T, 0, (y + 0.5) * T, -Math.PI / 2, 1]); }
  else for (const y of [2, 7]) for (let x = 1; x < bench - 1; x++) { seat(x, y + 1, Math.PI, x + y); seat(x, y + 2, 0, x + y + 3); chairs.push([(x + 0.5) * T, 0, (y + 0.35) * T, 0, 1], [(x + 0.5) * T, 0, (y + 3.65) * T, Math.PI, 1]); }
  r.g.add(many(solidify(F.chair(color)), chairs));
  // 店先
  divider(r, (bench + 0.5) * T, T, (D - 1) * T - 1, sb); const sx = store * T, z = (top + 1) * T, nw = wall(r, "N", (bench + 0.5) * T, z, Math.round(5.5 * T), ss, { niches: kind === "PJ" ? [[14, 45, 12, 58], [97, 124, 12, 58]] : [] });
  const off = T / 2; if (kind === "PJ") { add(nw, solidify(F.shelf(30, 3, "ware", { seed: 4, accent: color, step: 14, y0: 12 })), 14, 0, -7); add(nw, solidify(F.shelf(26, 3, "ware", { seed: 8, accent: color, step: 14, y0: 12 })), 97, 0, -7); }
  else { const g = new Grid(0, 0, 0, 50, 34, 4); g.box(0, 0, 0, 49, 32, 1, (x, y) => (x < 2 || x > 47 || y < 2 || y > 30 ? "timber:2" : "timber:0.75")); for (let i = 0; i < 5; i++) { const x = 6 + i * 9; g.box(x, 8, 2, x + 1, 22, 3, "timber:2.5"); g.box(x - 2, 20 + (i % 3), 2, x + 3, 24 + (i % 2) * 2, 3, i % 2 ? "steel:1.5" : "steel:1"); } add(nw, solidify(g), off + 2, 22, 1); }
  add(nw, solidify(F.banner(color, 25)), off + (kind === "PJ" ? 58 : 98), 24, 1); lampOn(r, nw, off + 74, 34);
  add(r.g, solidify(F.counter(21, color)), sx + 23, 0, z + 12); 
  add(r.g, solidify(F.rug(26, 13, color)), sx + 2.5 * T, 0, z + 2.5 * T); doorway(r, store + 2.5, D);
  if (gallery) {
    divider(r, (store + 5.5) * T, z, (D - 1) * T - 1, ss); const gx = (store + 6) * T, ng = wall(r, "N", (store + 5.5) * T + off / 2 + 0.25, z, Math.round(5.5 * T) - 6, sg);
    const pic = (u, w, h, seed) => { const g = new Grid(0, 0, 0, w, h, 2); g.box(0, 0, 0, w, h, 1, (x, y) => { const e = Math.min(x, y, w - x, h - y); return e < 2 ? "gold:1.75" : y < h * 0.4 + Math.sin(x / 4 + seed) * 2 ? (hash(x >> 2, y >> 1, seed) > 0.75 ? "sea:3" : "sea:2") : y < h * 0.55 + (hash(x >> 2, seed) > 0.5 ? 5 : 0) ? ["rose:2", "ochre:2", "lime:2"][mod((x >> 2) + seed, 3)] : "mist:2.75"; }); add(ng, solidify(g), u, 26, 1); };
    pic(10, 30, 22, 1); pic(76, 34, 24, 4); add(ng, solidify(F.banner(color, 32)), 58, 24, 1); lampOn(r, ng, 46, 34);
    [0, 1].forEach(i => add(r.g, solidify(F.showcase(i, color)), gx + 23, 0, z + (i * 2 + 0.5) * T)); r.lights.push([gx + 2.6 * T, 46, z + 2 * T, 0.9]);
    wall(r, "E", W * T, z, 4 * T, sg, { windows: [[46, 28, 18, 24]] });
  } else wall(r, "E", W * T, z, 4 * T, ss, { windows: [[46, 28, 18, 24]] });
  // 手前の壁は 1 枚で、塗りを部屋ごとに変える
  const shopEnd = (W - bench - 0.5) * T, shopStart = gallery ? (W - store - 5.5) * T : 0, exit = (W - store - 2.5) * T;
  const so = front(r, W * T, D * T, W * T, (store + 2.5) * T, (u, y) => (u > shopEnd ? sb : u < shopStart ? sg : ss)(u, y), [Math.round(shopEnd + (bench * T) / 4), Math.round(shopEnd + (bench * T * 3) / 4), ...(gallery ? [Math.round(shopStart / 2)] : [])].map(u => [u, 28, 18, 24]));
  add(so, solidify(F.banner(color, 34)), Math.round(shopEnd + (bench * T) / 2), 22, 1); for (const side of [-34, 34]) lampOn(r, so, Math.round(exit + side), 32);
  // 名前の看板。見本の名前は架空
  const m = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshLambertMaterial({ map: text(400, 100, c => { c.fillStyle = "#5c3e31"; c.fillRect(0, 0, 400, 100); c.fillStyle = "#f6f0e2"; c.font = font(700, 58); c.textAlign = "center"; c.fillText(kind === "PJ" ? "見本の工房" : "見本の小屋", 200, 70); }) })); m.position.set(off + 58, 57, 2.2); nw.add(m);
  r.lights.push([3 * T, 46, (D / 2 + 0.5) * T, 1], [sx + 2.5 * T, 46, z + 2.4 * T, 1]);
  r.people = [[1.35, D - 1.4, 1.2], [store + 2.4, D - 2.2, 0.2], [store + 0.9, D - 3.9, 0.1], gallery ? [store + 9.2, D - 2.2, -0.7] : [4.9, 1.6, -0.6]]; return r;
}
export const setGlass = c => glassMat.color.set(c);
