// town.json の地図どおりに、町全体を建てる。1 マス = 23 ボクセル（ADR.md の 2026-12-20 の行）。
// 地面は、1 画素 = 1 ボクセルの 1 枚の絵を貼る。段差・岸壁・階段だけを立体にして、面の数を抑える。
import * as THREE from "three";
import { Grid, hash, solidify, many, color, dye, twin } from "./grid.js";
import { MAP } from "./map.js";
import { paint, compass } from "./ground.js";
import { belfry, board, tree, bare, cypress, hedge, lamp, sign, flowers, rock } from "./pieces.js";
import * as B from "./buildings.js";
import * as H from "./harbor.js";
import { lime, mod, q } from "./kit.js";
import { news, text, font } from "./news.js";
import { sea, halos } from "./air.js";
import { SEASONS, blur, foliage, hue, litter, turf } from "./seasons.js";
import { Skin, cap, drape, field } from "./snow.js";

export const TILE = 23, N = 50, HALF = (N * TILE) / 2, HILL = 46, WATER = -9;
export const at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? null : MAP[y][x]);
const stairs = (x, y) => y >= 8 && y <= 11 && at(x, y) === "e";
// 丘は見た目だけ高くする。歩けるマスと道の探し方は、平らな地図のまま使える
export const level = (x, y) => (y <= 11 ? HILL : 0);
export const X = t => t * TILE - HALF;
// 足元の高さ。階段の上も含む
export function floor(wx, wz) {
  const tx = Math.floor((wx + HALF) / TILE), ty = Math.floor((wz + HALF) / TILE);
  return stairs(tx, ty) ? Math.max(0, HILL - 2 * Math.floor((wz - X(8)) / 4) - 2) : level(tx, ty);
}

// 道は小さな丸石、区画は大きな敷石、広場は縁取りのある石畳
const cobble = (x, z) => { const r = Math.floor(z / 6), u = x + mod(r, 2) * 4 + Math.floor(hash(r, 41) * 3), n = Math.floor(u / 8), e = mod(u, 8), v = mod(z, 6); if (e === 0 || v === 0 || ((e === 1 || e === 7) && (v === 1 || v === 5))) return "stone:1.25"; return `stone:${q(2.1 + (hash(n, r, 42) - 0.5) * 0.9 + (v === 1 ? 0.15 : 0))}`; };
const slab = (x, z) => { const a = mod(x, 23), b = mod(z, 23); return a === 0 || b === 0 ? "lime:1" : `lime:${q(1.6 + hash(Math.floor(x / 23), Math.floor(z / 23), 43) * 0.5 - (hash(x >> 2, z >> 2, 44) > 0.93 ? 0.25 : 0))}`; };
const PZ = [14 * TILE, 15 * TILE, 34 * TILE - 1, 27 * TILE - 1], ROSE = [24 * TILE, 22 * TILE + 12], rose = compass(...ROSE, 58);
const plaza = (x, z) => {
  const r = rose(x, z); if (r) return r;
  const e = Math.min(x - PZ[0], z - PZ[1], PZ[2] - x, PZ[3] - z);
  if (e < 3) return `lime:${mod(x + z, 14) === 0 ? 1 : 2.25}`; if (e > 12 && e < 17) return mod(x + z, 9) === 0 ? "slate:1" : `slate:${q(2 + hash((x + z) / 9 | 0, 5) * 0.5)}`;
  // 羅針盤から八方へ伸びる帯
  const dx = Math.abs(x - ROSE[0]), dz = Math.abs(z - ROSE[1]); if ((dx < 4 || dz < 4 || Math.abs(dx - dz) < 5) && e > 16) return `stone:${q(2.1 + hash(x >> 3, z >> 3, 45) * 0.4)}`;
  return paint.p(x, z) ?? "stone:1.5";
};
const ink = { b: (x, z) => paint.s(x, z), c: (x, z) => paint.f(x, z) ?? "timber:0.25", d: plaza, e: cobble, f: paint.g, g: paint.g, h: slab, i: slab, j: slab, k: slab, o: paint.g, p: slab, q: paint.g };
// 季節の塗り。草を季節の色に替え、冬は敷石の目地に雪を残す
const inks = s => {
  const g = turf(s, paint.g), icy = (f, gap) => (x, z) => { const c = f(x, z); return c === gap && blur(x & ~1, z & ~1, 19, 61) > 0.42 ? s.frost : c; }, yard = icy(slab, "lime:1");
  return { ...ink, f: g, g, o: g, q: g, ...(s.frost && { d: icy(plaza, "stone:1.5"), e: icy(cobble, "stone:1.25"), h: yard, i: yard, j: yard, k: yard, p: yard }) };
};
// s は季節の表の 1 行（夏は渡さない）。trees は、花びらと落ち葉を落とす木
function carpet(s, trees) {
  const tint = s ? inks(s) : ink, fallen = s?.litter && litter(s, trees, 12 * TILE), n = N * TILE, img = new ImageData(n, n), px = new Map(), rgb = name => { if (!px.has(name)) { const c = color(name).getHexString(); px.set(name, [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16))); } return px.get(name); };
  const soft = "fgob";
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    let k = at((x / TILE) | 0, (z / TILE) | 0);
    if (k === "a") k = "b";
    // 草は、隣の石や砂の上へ少しはみ出す
    const near = at(Math.floor((x + (hash(x >> 2, z >> 2, 13) - 0.5) * 9) / TILE), Math.floor((z + (hash(x >> 2, z >> 2, 14) - 0.5) * 9) / TILE));
    if (near && soft.includes(near) && k !== "c" && k !== "d") k = near; else if (soft.includes(k) && near === "b") k = near;
    const [r, g, b] = rgb(fallen?.(x, z) ?? tint[k](x, z)), i = (z * n + x) * 4; img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  const c = document.createElement("canvas"); c.width = c.height = n; c.getContext("2d").putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.anisotropy = 16; return t;
}
function land(to) {
  const pos = [], uv = [], idx = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = at(x, y); if (k === "a" || stairs(x, y)) continue;
    const b = pos.length / 3, h = level(x, y);
    for (const [i, j] of [[0, 0], [0, 1], [1, 1], [1, 0]]) { pos.push(X(x + i), h, X(y + j)); uv.push((x + i) / N, 1 - (y + j) / N); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: carpet() })); m.receiveShadow = true; to.add(m); return m;
}
// 高さの違うマスの境に、壁の 1 区切りを置く
function edges(to) {
  const wall = (h, seed, ivy = 0, [bloom, rare = 1] = ["violet:2", 0.6]) => { const g = new Grid(0, 0, -3, TILE - 1, h, 2); for (let x = 0; x < TILE; x++) for (let y = 0; y <= h; y++) g.set(x, y, 0, y > h - 3 ? null : lime(x, y, seed, y < 6 ? 1.25 : 1.7)); g.box(0, h - 2, -3, TILE - 1, h, 2, (x, y) => `lime:${y === h ? (x === 0 ? 1.5 : 2.6) : 1.75}`);
    // 上から垂れる蔦
    if (ivy) for (let x = 0; x < TILE; x++) for (let y = 0; y < h; y++) { const m = x >> 1, r = y >> 1, len = h * (0.25 + 0.7 * hash(m, seed, 3)) * Math.sin(((x + 0.5) / TILE) * Math.PI) ** 0.5; if (h - y < len && hash(m, r, seed) > 0.22) g.set(x, y, y > h - 4 ? 2 : 1, ivy > 1 && hash(m, r, seed + 1) > rare ? bloom : `grass:${q(0.75 + hash(m, r, seed + 2) * 1.5)}`); }
    return solidify(g); };
  const quay = [], hill = [], beach = [], posts = [], D = [[0, 1, 0], [1, 0, Math.PI / 2], [0, -1, Math.PI], [-1, 0, -Math.PI / 2]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (const [dx, dy, ry] of D) {
    const k = at(x, y), n = at(x + dx, y + dy); if (k === "a" || n === null) continue;
    const cx = X(x + 0.5), cz = X(y + 0.5), c = Math.cos(ry), s = Math.sin(ry), h = TILE / 2, spot = d => [cx - c * h + s * (h - d), cz + s * h + c * (h - d)];
    if (k === "b" && n === "a") beach.push([cx + dx * h, WATER, cz + dy * h, ry]);
    else if (k === "c") { if (n === "a") { const [a, b] = spot(0); posts.push([a, -30, b, ry]); } }
    else if (n === "a") { const [a, b] = spot(1); quay.push([a, -24, b, ry]); }
    else if (level(x, y) === HILL && !stairs(x, y) && (level(x + dx, y + dy) < HILL || stairs(x + dx, y + dy))) { const [a, b] = spot(1); hill.push([a, 0, b, ry]); }
  }
  to.add(many(wall(24, 1), quay)); const vines = [0, 1, 2].map(k => { const o = many(wall(HILL, 2 + k, k), hill.filter(([a, , b]) => [0, 1, 0, 2, 0][Math.floor(hash(a | 0, b | 0) * 5)] === k)); to.add(o); return o.children[0]; });
  // 砂浜は、水へ 3 段で下りる
  const g = new Grid(-12, -6, 0, 11, 9, 17); for (let d = 0; d < 18; d++) for (let x = -12; x < 12; x++) { const t = 8 - Math.floor(d / 2); g.box(x, -6, d, x, t, d, paint.s(x + 400, d + 90)); } to.add(many(solidify(g), beach));
  const p = new Grid(0, 0, -5, TILE - 1, 31, 1); p.box(0, 26, -1, TILE - 1, 30, 0, (x, y) => `timber:${y === 30 ? 2.25 : 1.25}`).box(3, 0, -4, 7, 34, 0, (_, y) => (y < 22 ? "timber:0.25" : "timber:1")); to.add(many(solidify(p), posts));
  // 丘へ上る石段
  const st = new Grid(0, 0, 0, TILE * 2 - 1, HILL, TILE * 4 - 1); for (let z = 0; z < TILE * 4; z++) { const h = Math.max(0, HILL - 2 * Math.floor(z / 4) - 2); st.box(0, Math.max(0, h - 3), z, TILE * 2 - 1, h, z, (x, y) => `lime:${y < h ? 1.25 : mod(z, 4) === 3 ? 2.75 : q(1.9 + (hash((x + (z >> 2) * 7) >> 4, z >> 2) - 0.5) * 0.5)}`); }
  const x0 = MAP[9].indexOf("e"); const o = solidify(st); o.position.set(X(x0), 0, X(8)); to.add(o);
  return { vines, ivied: (k, bloom) => wall(HILL, 2 + k, k, bloom).children[0].geometry };
}
// 町の外の丘。1 マスの柱を段々に積み、斜面に家と糸杉を散らす
function country(to, homes, cyp) {
  const cols = [], C = TILE * 2, tone = ["#7dad52", "#6fa34e", "#5f9449", "#a8c95e"].map(c => new THREE.Color(c)), plot = (x, z) => Math.floor(hash(Math.floor(x / 184), Math.floor(z / 138), 9) * 3.6) % 4;
  const ridge = (x, z) => { const s = Math.sin, n = s(x * 0.0021 + 1) * 0.5 + s(x * 0.0047 + z * 0.002) * 0.3 + s(z * 0.0035 + x * 0.0011) * 0.35 + 0.75; return Math.max(0, n); };
  const town = [], trees = [];
  for (let z = -HALF - 38 * C; z < 440; z += C) for (let x = -HALF - 44 * C; x < 2600; x += C) {
    const inside = x + C > -HALF && x < HALF && z + C > -HALF; if (inside) continue;
    if (x < 0 && z > X(28)) continue; if (z > X(43)) continue;
    const out = Math.max(-HALF - z, Math.abs(x) - HALF, 0), base = z < X(12) - 10 ? HILL : 0;
    const h = base + Math.round((Math.max(0, out - 60) * 0.32 * ridge(x, z)) / 14) * 14 - 1; cols.push([x + C / 2, h, z + C / 2]);
    const r = hash(x, z, 81), wood = hash(Math.floor(x / 230), Math.floor(z / 184), 82); if (out > 170 && out < 1100 && r > 0.95) town.push([x + C / 2, h + 1, z + C / 2, hash(z, x) > 0.7 ? 0.35 : 0, 5]); else if (out > 25 && out < 1700 && r < (wood > 0.55 ? 0.5 : 0.07)) trees.push([x + C * hash(x, z, 5), h + 1, z + C * hash(x, z, 6), r * 20, 4.2 + hash(x, z, 7) * 2.4]);
  }
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(C, 400, C), new THREE.MeshLambertMaterial(), cols.length), mat = new THREE.Matrix4();
  cols.forEach(([x, h, z], i) => { m.setMatrixAt(i, mat.makeTranslation(x, h - 200, z)); m.setColorAt(i, tone[plot(x, z)]); }); m.receiveShadow = true; m.frustumCulled = false; to.add(m);
  const light = (o, l) => { const i = many(o, l); i.children.forEach(c => { c.castShadow = false; }); to.add(i); return i.children[0]; };
  const farHomes = homes.map((o, i) => light(o, town.filter((_, k) => k % homes.length === i))), [pines, broad] = cyp.map((o, i) => light(o, trees.filter((_, k) => k % cyp.length === i)));
  // 葉の落ちる木は、夏のほかの季節では、林ごとに色を分けた 3 組に替える（夏は描く順も変えない）
  const kin = ([x, , z], k) => Math.floor((hash(Math.floor(x / 320), Math.floor(z / 280), 83) * 0.65 + hash(k, 84) * 0.35) * 2.99), groves = [0, 1, 2].map(j => light(cyp[1], trees.filter((t, k) => k % 2 === 1 && kin(t, k) === j)));
  groves.forEach(m => { m.visible = false; }); let slabs;
  return { farHomes, groves, pines, tint(s) { // 丘の色。冬は、段の上に雪の板を載せ、縁から半分だけ垂らす
    const t = s ? s.hills.map(color) : tone; cols.forEach(([x, , z], i) => m.setColorAt(i, t[plot(x, z)])); m.instanceColor.needsUpdate = true; broad.visible = !s; groves.forEach(o => { o.visible = !!s; });
    if (s?.frost && !slabs) { const on = cols.filter(([x, , z]) => blur(x, z, 240, 91) * 0.7 + hash(x, z, 92) * 0.3 > 0.27); slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(C + 0.6, 9, C + 0.6), new THREE.MeshLambertMaterial({ color: color("mist:3") }), on.length); on.forEach(([x, h, z], i) => slabs.setMatrixAt(i, mat.makeTranslation(x, h - 2.5, z))); slabs.receiveShadow = true; slabs.frustumCulled = false; to.add(slabs); }
    if (slabs) slabs.visible = !!s?.frost;
  } };
}
function shoreline() {
  const n = 250, s = N * TILE / n, land = [], out = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = at(Math.floor(x * s / TILE), Math.floor(y * s / TILE)); out[y * n + x] = k === "a" || k === "c" ? 255 : 0; }
  // 近い方から距離を広げる（2 回の走査）
  const d = Float32Array.from(out, v => (v ? 1e4 : 0)), g = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 1e4 : d[y * n + x]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d[y * n + x] = Math.min(g(x, y), g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + 1.41, g(x + 1, y - 1) + 1.41);
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) d[y * n + x] = Math.min(g(x, y), g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + 1.41, g(x - 1, y + 1) + 1.41);
  const t = new THREE.DataTexture(Uint8Array.from(d, v => Math.min(255, v * s)), n, n, THREE.RedFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// 区画の真ん中へ建てる。[左, 上, 幅, 奥行き] はマスの数
const LOTS = { office: [24, 30, 6, 6], market: [24, 39, 10, 4], lighthouse: [43, 44, 4, 4], tavern: [7, 20, 6, 6], school: [1, 20, 5, 6], library: [35, 16, 6, 6], arena: [14, 3, 9, 8], council: [30, 4, 7, 7], palace: [38, 3, 6, 8], observatory: [46, 2, 3, 4] };
const SHOPS = [[45, 15, 1], [45, 19, 3], [45, 23, 2], [45, 30, 1], [39, 29, 3], [45, 34, 2], [39, 33, 1], [45, 38, 1], [39, 38, 2]];
const GUILD = ["red", "sea", "gold", "green", "plum", "hide", "bronze", "rose", "slate"];

export function world() {
  const g = new THREE.Group(), solid = [], lampAt = [], smoke = [], movers = [];
  const put = (o, x, z, ry = 0, y) => { o.position.set(x, y ?? floor(x, z), z); o.rotation.y = ry; g.add(o); return o; };
  const lot = ([x, y, w, h]) => [X(x + w / 2), X(y + h / 2)];
  const tall = o => { o.updateMatrixWorld(true); solid.push({ o, box: new THREE.Box3().setFromObject(o) }); return o; };
  const T = {}, clock = (k, f) => { const t = performance.now(), r = f(); T[k] = Math.round(performance.now() - t); return r; };
  const soil = clock('land', () => land(g)), rim = clock('edges', () => edges(g)), named = {}, loose = [];
  for (const [k, l] of Object.entries(LOTS)) named[k] = tall(put(clock(k, () => solidify(B[k]())), ...lot(l)));
  tall(put(solidify(belfry(5)), ...lot([16, 15, 3, 4]))); const bd = put(solidify(board()), ...lot([19, 15, 5, 3])); bd.add(news()); tall(bd);
  SHOPS.forEach(([x, y, lv], i) => {
    const o = tall(put(solidify(B.workshop({ kind: i % 2 ? "shed" : "shop", level: i % 2 ? 1 : lv, mat: ["ochre", "mist", "rose", "sage"][(i >> 1) % 4], roof: GUILD[i], seed: i + 2 })), ...lot([x, y, 4, 3])));
    const s = new THREE.Mesh(new THREE.PlaneGeometry(50, 14), new THREE.MeshLambertMaterial({ map: text(400, 112, c => { c.fillStyle = "#5c3e31"; c.fillRect(0, 0, 400, 112); c.fillStyle = "#f6f0e2"; c.font = font(700, 66); c.textAlign = "center"; c.fillText(`工房 ${i + 1}`, 200, 80); }) })); s.position.set(0, 61.5, 24.1); o.add(s);
  });
  // 住宅街。色と高さの違う家を、段をずらして寄せる
  const h = (w, d, floors, mat, shut, seed, roof, arch) => solidify(B.house({ w, d, floors, mat, shut, seed, roof, arch }));
  const homes = clock('homes', () => [h(46, 46, 3, "rose", "sage", 3, "hip", true), h(40, 50, 2, "ochre", "sea", 4, "z"), h(56, 46, 2, "mist", "navy", 5, "hip"), h(42, 42, 3, "lime", "green", 6, "hip", true), h(60, 44, 2, "sage", "leather", 7, "x"), h(44, 48, 2, "rose", "green", 8, "z"), h(48, 46, 3, "ochre", "red", 9, "hip", true)]);
  [[2.9, 4.4, 0], [5.2, 4.2, 1], [7.7, 4.5, 2], [10.4, 4.2, 3], [3.2, 7.9, 4], [6.1, 8.3, 5], [8.5, 8, 6], [10.8, 8.4, 1]].forEach(([x, y, k]) => tall(put(homes[k].clone(), X(x), X(y), 0)));
  put(solidify(H.laundry(38)), X(3.9), X(5.4), 0, HILL + 58); put(solidify(H.laundry(30)), X(8.9), X(5.4), 0, HILL + 50);
  // 木。種類は場所で決める
  const kinds = clock('trees', () => [solidify(tree(0)), solidify(tree(1)), solidify(cypress()), solidify(tree(4))]), woods = [[], [], [], []], rocks = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = at(x, y), a = X(x + 0.5), b = X(y + 0.5), r = hash(x, y, 61); if (k === "o") woods[r < 0.34 ? 2 : r < 0.6 ? 0 : r < 0.82 ? 1 : 3].push([a, level(x, y), b, r * 40, 0.85 + hash(x, y, 62) * 0.35]); if (k === "q") rocks.push([a, level(x, y), b, r * 6, 1]); }
  const put1 = o => { g.add(o); return o.children[0]; }, grove = kinds.map((o, i) => put1(many(o, woods[i])));
  rocks.push([X(41.4), WATER - 4, X(47.6), 1, 1.6], [X(42), WATER - 4, X(48.7), 3, 1.2], [X(48), WATER - 5, X(47.4), 2, 1.7], [X(47.6), WATER - 3, X(48.6), 5, 1.1]); const crag = solidify(H.crag()), crags = put1(many(crag, rocks));
  const land2 = country(g, ["rose", "ochre", "mist", "lime"].map((m, i) => solidify(H.farHouse(m, i))), [0, 1].map(k => solidify(H.farTree(k))));
  // 生け垣・花・街灯・道しるべ
  const beds = [[], [], []]; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ("fg".includes(at(x, y)) && hash(x, y, 63) > 0.72) beds[Math.floor(hash(x, y, 64) * 3)].push([X(x + 0.5) + 4, level(x, y), X(y + 0.5), hash(x, y, 65) * 6, 1]);
  const garden = [0, 1, 3].map((s, i) => put1(many(solidify(flowers(s)), beds[i])));
  const lp = [[14.6, 19.6], [33.3, 19.6], [14.6, 26.3], [33.3, 26.3], [19.6, 26.3], [28.4, 26.3], [24.7, 11.6], [28.4, 11.6], [5.6, 28.7], [13.3, 28.7], [10.7, 36.3], [42.6, 16.5], [42.6, 22.5], [42.6, 28.5], [42.6, 34.5], [42.6, 41.5], [22.6, 30.4], [22.6, 35.6], [31.5, 38.6], [23.4, 38.6], [18.7, 36.2], [36.6, 38.4], [36.5, 11.4], [12.5, 11.4], [30, 11.4]];
  const post = solidify(lamp()); g.add(many(post, lp.map(([x, y]) => { const a = X(x), b = X(y), f = floor(a, b); lampAt.push([a, f + 47, b, f]); return [a, f, b, 0, 1]; })));
  loose.push(put(solidify(sign()), X(20.6), X(29.4), 0.15), put(solidify(sign()), X(28.6), X(14.4), -0.1));
  const hg = solidify(hedge(46)), hedges = [[29, 11.4], [31.2, 11.4], [21, 11.4], [23, 11.4], [35, 14.7], [37.4, 14.7]].map(([x, y]) => put(hg.clone(), X(x), X(y)));
  // 船着場
  const ship = put(solidify(H.caravel()), X(9), X(35.4), 0, WATER - 9); movers.push([ship, 0.5, 1.2, 0.018]);
  [[12.4, 33.6, 0.5, 0], [15.2, 34.7, 0.2, 1], [17.6, 34, -0.3, 2], [13.6, 40.6, 1.4, 3], [17.4, 41.8, -0.5, 1], [4.4, 32.2, 0.9, 0], [22.6, 46.3, 1.3, 1], [31.6, 46.4, 1.7, 3], [3.5, 43, 0.7, 1]].forEach(([x, y, r, k], i) => movers.push([put(solidify(H.boat(k)), X(x), X(y), r, WATER - 4), 0.8 + (i % 3) * 0.15, 1, 0.05]));
  ["red", "sea"].forEach((c, i) => g.add(many(solidify(H.pole(c)), [[11.2, 35.6], [14.2, 35.6], [17.2, 35.6], [12.6, 38.4], [15.8, 38.4], [10.6, 38.4], [21.8, 45], [27, 45.2], [33, 45.2]].filter((_, k) => k % 2 === i).map(([x, y]) => [X(x), -28, X(y), 0, 1]))));
  loose.push(put(solidify(H.cargo(0)), X(18.4), X(38), 0, 0), put(solidify(H.cargo(1)), X(12.1), X(37.7), 0.2, 0), put(solidify(H.cargo(1)), X(21), X(33.4), 1.57));
  [["red:2", "cream:3"], ["sea:2", "cream:3"], ["gold:2", "cream:3"]].forEach((c, i) => loose.push(put(solidify(H.stall(c, i * 2)), X(31.4 + i * 2.3), X(34.6 - i * 0.7), -0.12 * i)));
  // 広場に渡す旗
  const bt = solidify(H.bunting(200, 16)); const line = (a, b, y) => { const o = bt.clone(), dx = b[0] - a[0], dz = b[1] - a[1]; put(o, a[0], a[1], -Math.atan2(dz, dx), y); o.scale.x = Math.hypot(dx, dz) / 200; };
  line([X(14.6), X(26.3)], [X(19.6), X(26.3)], 56); line([X(28.4), X(26.3)], [X(33.3), X(26.3)], 56); line([X(33.3), X(19.6)], [X(33.3), X(26.3)], 56); line([X(14.6), X(19.6)], [X(14.6), X(26.3)], 56);
  const water = sea(shoreline(), HALF); water.position.y = WATER; g.add(water);
  // 灯りのにじみ。街灯に、灯台と酒場と船を足す
  const lh = lot(LOTS.lighthouse), tv = lot(LOTS.tavern); const glow = halos([...lampAt, [tv[0] + 25, 34, tv[1] + 66, 0], [tv[0] - 36, 45, tv[1] + 22, 0], [X(9), 50, X(32.8), -40]]); g.add(glow); g.add(halos([[lh[0], 184, lh[1], 14]], { size: 420, pool: 60 }));
  const ray = new THREE.Mesh(new THREE.ConeGeometry(120, 1500, 4, 1, true).translate(0, -750, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ffdf9a", transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); ray.position.set(lh[0], 184, lh[1]); ray.userData.time = (l, k) => { ray.visible = k === "night"; }; ray.userData.tick = t => { ray.rotation.y = t * 0.25; }; g.add(ray);
  // 雲・煙・鴎
  [0, 1, 2].forEach(i => { const c = many(solidify(H.cloud(i + 1)), Array.from({ length: 6 }, (_, k) => [-3600 + ((k * 1310 + i * 470) % 7200), 760 + hash(k, i) * 500, -1900 - hash(i, k) * 2300, 0, 13 + hash(k, i, 3) * 13])); c.children.forEach(m => { m.castShadow = m.receiveShadow = false; }); c.userData.tick = t => { c.position.x = ((t * (4 + i * 2) + 900) % 1800) - 900; }; g.add(c); });
  const puffs = [[tv[0] + 34, 134, tv[1] - 36], [X(6.1) - 14, HILL + 110, X(8.3) - 14], [X(47) + 30, 100, X(20.5) - 18], [X(41) + 30, 100, X(30.5) - 18]], pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: "#e8e4e0", transparent: true, opacity: 0.55 }), puffs.length * 9), mx = new THREE.Matrix4(); pm.frustumCulled = false;
  pm.userData.tick = t => puffs.forEach(([x, y, z], i) => { for (let k = 0; k < 9; k++) { const a = (t * 0.11 + k / 9 + i * 0.37) % 1, s = (3 + a * 9) * (a > 0.8 ? (1 - a) * 5 : 1); pm.setMatrixAt(i * 9 + k, mx.makeScale(s, s, s).setPosition(x + Math.round(a * a * 34 + Math.sin(k * 3 + a * 5) * 3), y + a * 64, z + Math.round(Math.sin(k * 5) * 3))); } pm.instanceMatrix.needsUpdate = true; }); g.add(pm);
  const wings = [solidify(H.gull(true)), solidify(H.gull(false))]; for (let i = 0; i < 9; i++) { const b = new THREE.Group(), a = wings[0].clone(), c = wings[1].clone(); b.add(a, c); const r = 90 + hash(i, 1) * 190, y = 110 + hash(i, 2) * 90, cx = X(i < 6 ? 13 : 42), cz = X(i < 6 ? 36 : 45), v = 0.12 + hash(i, 3) * 0.1; b.userData.tick = t => { const p = t * v + i * 2.1; b.position.set(cx + Math.cos(p) * r, y + Math.sin(p * 2.3) * 14, cz + Math.sin(p) * r * 0.8); b.rotation.y = -p; const f = (t * 3 + i) % 4 < 1.6 ? Math.floor(t * 7 + i) & 1 : 1; a.visible = !f; c.visible = !!f; }; g.add(b); }
  const ticks = []; g.traverse(o => o.userData.tick && ticks.push(o.userData.tick));
  g.tick = t => { ticks.forEach(f => f(t)); movers.forEach(([o, v, a, r], i) => { o.position.y = (o.userData.y ??= o.position.y) + Math.sin(t * v + i) * a; o.rotation.z = Math.sin(t * v * 0.8 + i * 2) * r; }); };
  g.solid = solid; g.T = T;

  // 季節。夏は、上で建てた姿のまま。ほかの季節の形と絵は、はじめて選んだときに作って取っておく
  const swaps = [], swap = (mesh, make) => swaps.push({ mesh, base: mesh.geometry, made: {}, make }), shape = o => solidify(o).children[0].geometry, once = f => { const c = {}; return (s, base, k) => (c[k] ??= f(s, base)); };
  // make が返す形に差し替える。undefined は夏のまま、null は隠す
  const dyed = (key, seed) => (s, base) => dye(twin(base), foliage(s[key], seed)), mossy = (s, base) => dye(twin(base), (l, x, y, z) => hue(s.turf, l, hash(x >> 3, z >> 3, 56)));
  [0, 1, 4].forEach((seed, j) => swap(grove[[0, 1, 3][j]], (s, base) => (s.trees ? dye(twin(base), foliage(s.trees[j], j)) : shape(cap(bare(seed), { share: 0.45, seed })))));
  swap(grove[2], s => (s.frost ? shape(cap(cypress(), { n: 3, share: 0.5 })) : undefined));
  [0, 1, 3].forEach((seed, i) => swap(garden[i], s => (s.beds ? dye(shape(flowers(seed, s.beds)), foliage(s.turf, seed)) : null)));
  const trimmed = once(dyed("hedge", 4)); hedges.forEach(o => swap(o.children[0], trimmed)); swap(crags, mossy);
  rim.vines.forEach((m, k) => k && swap(m, s => dye(rim.ivied(k, s.bloom), foliage(s.ivy, k))));
  swap(land2.pines, s => (s.frost ? shape(cap(H.farTree(0), { n: 0, share: 0.8 })) : undefined));
  land2.groves.forEach((m, j) => swap(m, (s, base) => (s.far ? dye(twin(base), foliage(s.far[j], j)) : shape(cap(H.farBare(), { n: 0, share: 0.7, seed: j })))));
  land2.farHomes.forEach((m, i) => swap(m, s => (s.frost ? shape(cap(H.farHouse(["rose", "ochre", "mist", "lime"][i], i), { n: 1, share: 0.85, seed: i })) : undefined)));
  // 建物の蔦・葡萄棚・鉢の葉は、建物の形はそのままで、葉の面だけを塗り直す
  const plants = [...new Set(solid.flatMap(({ o }) => o.children.map(m => m.geometry)).filter(o => o?.userData.leaf))], ruin = named.arena.children[0].geometry;
  const forest = woods.flatMap((l, i) => l.map(([x, , z]) => ({ x: x + HALF, z: z + HALF, i })));
  // 雪。地面・建物・小物の上を 1 枚にまとめ、建物ごとの範囲を覚えておく
  function snowfall() {
    const M = (N * TILE) >> 1, under = new Uint8Array(M * M), skin = new Skin(), cover = (x, z) => { const a = Math.floor((x + HALF) / 2), b = Math.floor((z + HALF) / 2); if (a >= 0 && b >= 0 && a < M && b < M) under[b * M + a] = 1; };
    const ground = field(skin, { N, T: TILE, tile: at, high: level, steps: (x, y, z) => (stairs(x, y) ? Math.max(0, HILL - 2 * Math.floor((z - 8 * TILE) / 4) - 2) + 1 : null), under, trees: forest.map(({ x, z }) => [x - HALF, z - HALF, 11]), lamps: lampAt.map(([x, , z]) => [x, z]) });
    const spot = o => ({ x: o.position.x, y: o.position.y, z: o.position.z, ry: o.rotation.y }), foot = ground.walk, round = (x, z) => { for (const a of [-1, 1]) for (const b of [-1, 1]) cover(x + a, z + b); }; // 斜めに置いた物は、まわりを 1 ボクセル空ける
    for (const s of solid) skin.part(s, () => drape(skin, s.o, spot(s.o), { bare: SHOPS.some(([x, y]) => s.o.position.x === X(x + 2) && s.o.position.z === X(y + 1.5)) ? 0.49 : 0.4, foot, cover })); // 工房は、ギルドの色が見えるように薄く積もる
    skin.part(null, () => {
      for (const o of loose) drape(skin, o, spot(o), { bare: 0.36, cover: round }); for (const o of hedges) drape(skin, o, spot(o), { bare: 0.24, deep: 3, cover });
      for (const [x, y, z, ry, k] of rocks) drape(skin, crag, { x, y, z, ry, k }, { bare: 0.36 }); for (const [x, , z, f] of lampAt) drape(skin, post, { x, y: f, z }, { bare: 0.28 });
      ground.lay();
    });
    const m = skin.mesh([new THREE.MeshLambertMaterial({ vertexColors: true })]); m.userData.parts = skin.parts; g.add(m); return m;
  }
  const maps = { summer: soil.material.map }; let snow, now = "summer";
  g.season = k => {
    if (k === now) return; now = k; const s = k === "summer" ? null : SEASONS[k], t = performance.now();
    soil.material.map = maps[k] ??= carpet(s, s.trees ? forest.filter(o => o.i !== 2).map(o => ({ ...o, list: s.trees[o.i > 2 ? 2 : o.i] })) : []);
    for (const w of swaps) { const made = s ? (k in w.made ? w.made[k] : (w.made[k] = w.make(s, w.base, k))) : undefined; w.mesh.geometry = made ?? w.base; w.mesh.visible = made !== null; }
    for (const o of plants) dye(o, s && (o === ruin ? (l, x, y, z) => hue(s.turf, l, hash(x >> 3, z >> 3, 56)) : foliage(s.leaf)));
    land2.tint(s); if (s?.frost) snow ??= snowfall(); if (snow) snow.visible = !!s?.frost;
    glow.children[1].position.y = s?.frost ? 2.2 : 0; // 光だまりは、雪の上に映す
    T[k] = Math.round(performance.now() - t);
  };
  // 隠した建物の雪も、一緒に薄くする。glass は、材質を半透明にする関数
  g.veil = glass => {
    if (!snow) return; const o = snow.geometry; snow.material[1] ??= glass(snow.material[0]); o.clearGroups(); let last;
    for (const [s, from, n] of snow.userData.parts) { const i = s?.off ? 1 : 0; if (last?.materialIndex === i) last.count += n; else { o.addGroup(from, n, i); last = o.groups.at(-1); } }
  };
  return g;
}
