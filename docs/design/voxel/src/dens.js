// 小さな部屋の見本。酒場の奥の部屋、工房の 3 段目の部屋、屋内の喫煙所、住宅街の個人の部屋。
// 広さ・間取り・使いみちの細部は、どれも仮。1 マス = 23 ボクセル。手前の壁は作らず、背を向けた壁は隠す（rooms.js と同じ）。
import * as THREE from "three";
import { Grid, solidify, hash, many, color } from "./grid.js";
import { q, mod, iron, planks, lime } from "./kit.js";
import * as E from "./extras.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { barrel, place } from "./stage.js";
import { T, add, base, doorway, floor, wall, lampOn, wood } from "./rooms.js";
import { disc, ball, line, bench } from "./fittings.js";
import * as F from "./furniture.js";

const put = (r, o, x, z, ry = 0, y = 0) => add(r.g, o.isObject3D ? o : solidify(o), x, y, z, ry);
const sign = (to, lines, w, h, x, y, z, o) => { const m = E.label(lines, w, h, o); m.position.set(x, y, z); to.add(m); return m; };
const plank = (x, z, lv = 2, s = 0) => `timber:${mod(z, 5) === 0 ? lv - 0.75 : q(lv + (hash(Math.floor(z / 5), x >> 4, s) - 0.5) * 0.5)}`;
// 1 マス 1 文字の絵を、厚みを付けて貼る。rows は上の行から、"." は何も置かない
const art = (g, x0, y1, z, rows, key, d = 0) => rows.forEach((row, r) => [...row].forEach((c, i) => c !== "." && g.box(x0 + i, y1 - r, z, x0 + i, y1 - r, z + d, key[c])));

// 止まった住人を 1 つの形にまとめる。turn で姿勢を、tint で色を替える
function bake(spec, turn, tint = c => c) {
  const a = build(spec), pos = [], nor = [], col = [], idx = [], v = new THREE.Vector3(), c = new THREE.Color(), n = new THREE.Matrix3();
  pose(a, "idle", 1); turn?.(a.nodes); a.root.updateMatrixWorld(true);
  a.root.traverseVisible(o => {
    if (!o.isMesh) return;
    const { position, normal, color: tone } = o.geometry.attributes, from = pos.length / 3; n.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < position.count; i++) { pos.push(...v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld)); nor.push(...v.fromBufferAttribute(normal, i).applyMatrix3(n).normalize()); col.push(...tint(c.fromBufferAttribute(tone, i))); }
    for (const i of o.geometry.index.array) idx.push(from + i);
  });
  const g = new THREE.BufferGeometry(); for (const [k, list] of [["position", pos], ["normal", nor], ["color", col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(list, 3)); g.setIndex(idx); return g;
}

// ───── 酒場の奥の部屋（人狼） ─────

// 幽霊。同じ住人を霧の色で透かす。先に奥行きだけを描き、体の中が重なって見えないようにする
function ghost(spec, turn) {
  const pale = c => { const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return color(l < 0.035 ? "slate:1" : `mist:${q(Math.min(3, 1 + Math.sqrt(l) * 2.4))}`); }, geo = bake(spec, turn, pale), out = new THREE.Group();
  const veil = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true })), body = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false, emissive: color("mist:1"), emissiveIntensity: 0.25 }));
  veil.renderOrder = 1; body.renderOrder = 2; out.add(veil, body); return out;
}
const drift = n => { n.legL.visible = n.legR.visible = false; n.head.rotation.set(0.14, 0.2, 0.06); };

// 12 人まで囲める丸い卓。夜空の色の布を張り、真ん中に月の灯りを置く
function moonTable(R = 32) {
  const g = new Grid(-R - 1, 0, -R - 1, R + 1, 44, R + 1);
  disc(g, 0, 0, 13, 0, 1, "timber:0.75"); disc(g, 0, 0, 10, 2, 3, "timber:1.5"); disc(g, 0, 0, 5, 4, 13, x => `timber:${x < 0 ? 1.5 : 1}`);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; line(g, [Math.cos(a) * 5, 6, Math.sin(a) * 5], [Math.cos(a) * 24, 12, Math.sin(a) * 24], 2, "timber:1.25"); }
  disc(g, 0, 0, R - 2, 13, 14, "timber:0.75");
  disc(g, 0, 0, R, 15, 16, (x, y, z) => {
    const d = Math.hypot(x + 0.5, z + 0.5), a = mod((Math.atan2(z + 0.5, x + 0.5) * 6) / Math.PI, 1);
    if (y < 16) return "timber:1.25";
    if (d > R - 5) return `timber:${a * d < 1.6 ? 1.25 : 2.35}`;
    if (d > R - 6.2) return "gold:1.75";
    return d > 14.5 && d < 15.6 ? "sea:1.75" : `navy:${q(1.9 + (hash(x >> 2, z >> 2, 3) - 0.5) * 0.5)}`;
  });
  // 満月の灯り
  disc(g, 0, 0, 6, 17, 17, "gold:1.25"); disc(g, 0, 0, 4, 18, 19, "gold:2"); g.box(-1, 20, -1, 0, 23, 0, "gold:1.5");
  const crater = [[-3, 32, 3, 2.4], [3, 28, 4, 1.8], [2, 34, 2, 1.6], [-5, 27, 0, 1.8]];
  ball(g, 0, 30, 0, 6.6, (x, y, z) => (crater.some(([a, b, c, r]) => Math.hypot(x - a, y - b, (z - c) * 0.6) < r) ? "glow:1.1" : "glow:2.4"));
  for (let k = 0; k < 40; k++) { const a = (k / 40) * Math.PI * 2; g.set(Math.round(Math.cos(a) * 8.4 - 0.5), 30 + Math.round(Math.sin(a) * 8.4), 0, "gold:2.25"); }
  return g.box(-1, 39, 0, 0, 41, 0, "gold:2.5");
}
const MOON = [".gg.", "g...", "g...", ".gg."], VILLAGER = ["....rrr....", "...rrrrr...", ".rrrrrrrrr.", "...sssss...", "...sksks...", "...sssss...", "....sss....", "..bbbbbbb..", ".bbbwwwbbb.", ".bbbwwwbbb.", ".bbbwwwbbb."];
const WOLF = ["k.........k", "kk.......kk", "klk.....klk", "klkkkkkkklk", "kkkkkkkkkkk", "kkkkkkkkkkk", "kyykkkkkyyk", "kkykkkkkykk", ".kkkcccktk.", "..kkcncck..", "...kcccc..."], SEER = ["...sssss...", "..slssssss.", ".sllsssssS.", ".slsssssSS.", ".sssssssSS.", ".ssssssSSS.", "..sssSSSS..", "...SSSSS...", "..ggggggg..", ".ggppppggg.", "ggggggggggg"];
const INK = { r: "red:2", s: "skin", k: "dark:0.75", l: "dark:2", y: "gold:2.25", c: "cream:2", n: "dark:0", g: "gold:1.5", b: "green:2", w: "cream:3", p: "plum:1" };
// 札 1 枚。役職があれば表、なければ伏せた裏
function card(face) {
  const g = new Grid(-4, 0, -5, 4, 1, 5), edge = (x, z) => x === -4 || x === 3 || z === -5 || z === 4;
  g.box(-4, 0, -5, 3, 0, 4, (x, _, z) => (edge(x, z) ? "cream:3" : face ? "cream:2.5" : (x + z) & 2 ? "red:1.5" : "red:1.9"));
  (face ?? MOON).forEach((row, j) => [...row].forEach((c, i) => c !== "." && g.set((face ? -3 : -2) + i, 0, (face ? -4 : -2) + j, face ? { r: "red:2", k: "dark:0.75", y: "gold:2.25", s: "sea:2.25", g: "gold:1.5", b: "green:2" }[c] : "gold:2.25")));
  return g;
}
const SMALL = [["..rr..", ".rrrr.", "rrrrrr", "..ss..", "..ss..", ".bbbb.", "bbbbbb", "bbbbbb"], ["k....k", "kk..kk", "kkkkkk", "kykkyk", "kkkkkk", ".kkkk.", "..kk..", "..kk.."], [".ssss.", "ssssss", "ssssss", "ssssss", ".ssss.", ".gggg.", "gggggg", "......"]];

// 昼と夜の盤。奥の円板が回り、上の半分に今の空が出る。下の半分は、町と海の浮き彫りが隠す
const TURN = { morning: 1.15, day: 0, dusk: -1.15, night: Math.PI };
function dial() {
  const out = new THREE.Group(), R = 25, g = new Grid(-R - 5, -R - 5, 0, R + 5, R + 7, 9), s = new Grid(-R, -R, 0, R, R, 1);
  const cloud = [[-14, 6, 2.6], [-10, 7, 3.6], [-6, 6, 2.4], [13, 9, 3], [17, 8, 2.4]], star = [[-9, -9], [9, -7], [-15, -14], [13, -15], [-5, -21], [7, -21], [-19, -7], [19, -8]];
  for (let x = -R - 5; x < R + 5; x++) for (let y = -R - 5; y < R + 5; y++) {
    const d = Math.hypot(x + 0.5, y + 0.5), sun = Math.hypot(x + 0.5, y - 13.5), moon = Math.hypot(x + 0.5, y + 14.5);
    if (d < R + 4) g.set(x, y, 0, "timber:0.75");
    if (d >= R - 2 && d < R + 4) { const rim = d > R + 2.4 || d < R - 0.8; g.box(x, y, 1, x, y, rim ? 4 : 5, d > R + 2.4 ? "gold:0.75" : rim ? "gold:1.25" : "gold:1.9"); }
    if (d >= R) continue;
    if (y >= 0) { const ray = mod((Math.atan2(y - 13.5, x + 0.5) * 6) / Math.PI, 1) < 0.5; s.set(x, y, 0, sun < 9.5 && ray ? "gold:1.5" : cloud.some(([a, b, r]) => Math.hypot(x - a, (y - b) * 1.3) < r) ? "cream:3" : `sea:${y > 15 ? 2 : y > 7 ? 2.4 : 2.75}`); if (sun < 6) s.set(x, y, 1, sun < 4 ? "gold:2.25" : "gold:2"); }
    else { s.set(x, y, 0, star.some(([a, b]) => Math.abs(x - a) + Math.abs(y - b) < 2) ? "cream:2.75" : `navy:${y < -15 ? 0.5 : y < -7 ? 1 : 1.5}`); if (moon < 7 && Math.hypot(x - 2.5, y + 12.5) > 5.4) s.set(x, y, 1, moon > 5.8 ? "cream:2.25" : "cream:3"); }
  }
  // 町と海。家の窓だけ灯す
  for (const [x, w, top, c] of [[-22, 6, -5, "rose"], [-15, 7, -1, "ochre"], [-7, 6, -4, "lime"], [0, 6, -2, "rose"], [17, 6, -5, "ochre"]]) { g.box(x, -14, 3, x + w - 1, top, 4, `${c}:2`); for (let k = 0; k * 2 < w; k++) g.box(x - 1 + k, top + 1 + k, 3, x + w - k, top + 1 + k, 5, "red:2"); g.box(x + 2, top - 3, 5, x + 3, top - 1, 5, "glow:1.5"); }
  g.box(8, -14, 3, 14, 4, 5, (x, y) => (y === 0 || y === -6 ? "lime:1.25" : "lime:2.5")).box(10, 1, 6, 12, 3, 6, "gold:1.5"); for (let k = 0; k < 4; k++) g.box(7 + k, 5 + k, 3, 15 - k, 5 + k, 5, "red:2.25"); g.box(11, 9, 4, 11, 11, 4, "gold:2.25");
  for (let k = 0; k < 3; k++) for (let x = -R; x < R; x++) { const top = -8 - k * 5 + Math.round(Math.sin(x / 2.6 + k * 2) * 1.2); for (let y = -R; y <= top; y++) if (Math.hypot(x + 0.5, y + 0.5) < R - 1) g.box(x, y, 3, x, y, 5 + k, y === top ? "sea:3" : `sea:${1.9 - k * 0.3}`); }
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, x = Math.round(Math.sin(a) * (R + 0.8) - 0.5), y = Math.round(Math.cos(a) * (R + 0.8) - 0.5); g.box(x - 1, y - 1, 6, x + 1, y + 1, 6, k % 3 ? "gold:1.25" : "gold:2.75"); }
  for (let k = 0; k < 5; k++) g.box(-1 - k, R - 1 + k, 7, k, R - 1 + k, 8, "red:2.25");
  out.add(solidify(g)); const sky = solidify(s); sky.position.z = 1; out.add(sky);
  const [day, night] = ["二日目の昼", "二日目の夜"].map(t => sign(out, [t], 30, 8, 0, -17.5, 8.2, { bg: "#5c3e31", ink: "#f6f0e2", size: 66 }));
  out.userData.time = (_, k) => { sky.rotation.z = TURN[k]; night.visible = k === "dusk" || k === "night"; day.visible = !night.visible; };
  return out;
}
// 役職の見本札。はじめての人が、始める前に見る
function roles() {
  const out = new THREE.Group(), g = new Grid(-31, 0, 0, 31, 40, 6), KEY = { ...INK, s: "hide:2.25" };
  g.box(-30, 0, 0, 29, 34, 1, (x, y) => (Math.min(x + 30, 29 - x, y, 34 - y) < 2 ? "timber:2" : "timber:0.75")).box(-31, 35, 0, 30, 36, 4, "timber:2.25");
  [[VILLAGER, "村人", KEY], [WOLF, "人狼", { ...KEY, t: "dark:0.75" }], [SEER, "占い師", { ...KEY, s: "sea:2.25", l: "sea:3", S: "sea:1.75" }]].forEach(([rows, name, key], i) => {
    const x = -19 + i * 19; g.box(x - 8, 4, 2, x + 7, 31, 3, (a, y, z) => (z < 3 || a === x - 8 || a === x + 7 || y === 4 || y === 31 ? "gold:1.75" : "cream:2.75")); art(g, x - 6, 28, 4, rows, key);
    sign(out, [name], 13, 6, x, 9.5, 4.2, { bg: "#5c3e31", ink: "#f6f0e2", size: 42 });
  });
  out.add(solidify(g)); return out;
}
// 投票の箱。脚の付いた台に載せ、札を上の口から入れる
function ballot() {
  const out = new THREE.Group(), g = new Grid(-12, 0, -10, 12, 42, 10);
  disc(g, 0, 0, 8, 0, 1, "timber:1"); disc(g, 0, 0, 5.5, 2, 2, "timber:1.75"); disc(g, 0, 0, 2.4, 3, 15, (x, y) => (y === 9 ? "gold:2" : `timber:${x < 0 ? 1.75 : 1.25}`));
  g.box(-11, 16, -9, 10, 17, 8, (_, y) => (y === 17 ? "timber:2.25" : "timber:1.25"));
  g.box(-8, 18, -6, 7, 29, 5, (x, y, z) => { const e = [Math.abs(x + 0.5) > 6, y < 20 || y > 27, z < -4 || z > 3].filter(Boolean).length; return e > 1 ? "gold:1.75" : "timber:1.6"; });
  g.box(-9, 30, -7, 8, 31, 6, (x, y, z) => (y === 31 && z > -2 && z < 1 && Math.abs(x + 0.5) < 5 ? null : y === 31 ? "timber:2.5" : "timber:1.5")).box(-4, 30, -1, 3, 30, 0, "dark:0.25");
  g.box(-2, 30, -1, 2, 38, -1, (x, y) => (y === 38 || x === -2 || x === 2 ? "cream:3" : "red:1.75"));
  out.add(solidify(g)); sign(out, ["投票"], 11, 6, 0, 24, 6.2, { bg: "#f6f0e2", ink: "#2a1d1c", size: 52 }); return out;
}
// 見守る人の席。1 段高い床に手すりを付け、卓へ向けて長椅子を 2 つ置く
function gallery(w, d) {
  const g = new Grid(0, 0, 0, w, 24, d + 8), gap = 14, c = w >> 1;
  g.box(0, 0, 0, w - 1, 4, d - 1, (x, y, z) => (y === 4 ? plank(x, z, 1.9, 5) : z < d - 1 ? "timber:0.5" : mod(x, 23) < 2 ? "timber:1.75" : "timber:1")).box(0, 4, d, w - 1, 5, d, "timber:2.25").box(c - gap, 0, d + 1, c + gap - 1, 2, d + 7, (_, y) => (y === 2 ? "timber:2" : "timber:1"));
  for (const [a, b] of [[0, c - gap], [c + gap, w]]) {
    g.box(a, 16, d - 3, b - 1, 17, d - 1, (_, y) => (y === 17 ? "timber:2.5" : "timber:1.5"));
    for (let x = a + 4; x < b - 3; x += 6) g.box(x, 5, d - 2, x + 1, 15, d - 2, (_, y) => (y === 10 ? "gold:1.5" : "timber:1.4"));
    for (const x of [a, b - 4]) g.box(x, 5, d - 4, x + 3, 19, d - 1, (_, y) => (y > 18 ? "gold:2" : "timber:1.75"));
  }
  return g.cut(c - gap, 5, d - 4, c + gap - 1, 24, d);
}
// 月の満ち欠けを縁に並べた丸い敷物
function moonRug(R = 62) {
  const g = new Grid(-R - 1, 0, -R - 1, R + 1, 0, R + 1);
  for (let x = -R; x < R; x++) for (let z = -R; z < R; z++) {
    const d = Math.hypot(x + 0.5, z + 0.5), a = Math.atan2(x + 0.5, z + 0.5), k = Math.round((a * 4) / Math.PI);
    if (d >= R) continue;
    const mx = Math.sin((k * Math.PI) / 4) * 53.5, mz = Math.cos((k * Math.PI) / 4) * 53.5, dx = x + 0.5 - mx, m = Math.hypot(dx, z + 0.5 - mz), p = mod(k, 8), lit = p === 4 || (p < 4 ? dx > 3.4 - p * 1.7 : dx < (8 - p) * 1.7 - 3.4);
    g.set(x, 0, z, d > R - 1.6 ? (mod(Math.floor(a * 40), 2) ? "gold:1" : "gold:2") : m < 4.6 ? (lit ? "cream:2.75" : "navy:1.75") : Math.abs(d - 45.5) < 0.8 || Math.abs(d - 60) < 0.7 ? "gold:1.5" : `plum:${q(0.6 + (hash(x >> 2, z >> 2, 9) - 0.5) * 0.5)}`);
  }
  return g;
}
// 掛け具。上着と帽子
function pegs() {
  const g = new Grid(0, 0, 0, 36, 32, 8);
  g.box(0, 24, 0, 33, 27, 1, "timber:1.5"); for (const x of [4, 15, 26]) g.box(x, 24, 2, x + 1, 25, 5, "gold:1.75");
  g.box(0, 2, 2, 9, 24, 4, (x, y, z) => (y > 21 && Math.abs(x - 4.5) > 3 ? null : z === 4 && mod(x, 3) === 0 ? "red:1.25" : y < 4 ? "gold:1.5" : "red:1.75"));
  for (let x = -7; x < 7; x++) for (let y = -7; y < 7; y++) { const d = Math.hypot(x + 0.5, y + 0.5); if (d < 6.6) g.box(16 + x, 20 + y, 2, 16 + x, 20 + y, d < 3.6 ? 5 : 3, d < 3.6 ? "rope:2" : d < 4.6 ? "red:2" : `rope:${mod(Math.floor(d), 2) ? 1.5 : 2.25}`); }
  return g.box(24, 6, 2, 30, 24, 3, (x, y) => (y > 21 && Math.abs(x - 27) > 1 ? null : y < 9 ? (mod(x, 2) ? "cream:3" : null) : mod(y, 6) < 2 ? "cream:2.75" : "sea:1.75"));
}
export function den() {
  const W = 9, D = 9, H = 82, r = base(W, D, "酒場の奥の部屋"), cx = 104, cz = 127, Z = D * T; r.h = H;
  // 酒場と同じ石の腰壁と柱。上の布だけ、夜の色に替える
  const skin = posts => (u, y) => (y < 22 ? (y === 21 ? "slate:2.5" : lime(u, y, 7, 1.75).replace("lime", "stone")) : y < 24 ? "timber:1.75" : y > H - 6 ? "timber:1.25" : posts.some(p => u >= p && u < p + 4) ? `timber:${posts.includes(u) ? 0.5 : 1.25}` : `plum:${q((Math.abs(mod(u, 14) - 7) + Math.abs(mod(y + (Math.floor(u / 14) & 1) * 9, 18) - 9) < 3 ? 1.4 : 0.8) + (hash(u >> 3, y >> 3, 7) - 0.5) * 0.3)}`);
  floor(r.g, [[0, 1, W, D - 1]], wood);
  const n = wall(r, "N", 0, T, Z, skin([0, 66, 137, 203]), { h: H }), e = wall(r, "E", Z, T, Z - T, skin([0, 90, 180]), { h: H, windows: [[45, 32, 18, 26], [138, 32, 18, 26]] }), w = wall(r, "W", 0, Z, Z - T, skin([0, 88, 180]), { h: H, windows: [[122, 32, 18, 26]] });
  add(n, dial(), 103.5, 50, 1); add(n, roles(), 35, 34, 1); lampOn(r, n, 69, 38); lampOn(r, n, 140, 38);
  { const g = new Grid(-27, 0, 0, 27, 36, 4); g.box(-26, 0, 0, 25, 32, 1, (x, y) => (Math.min(x + 26, 25 - x, y, 32 - y) < 2 ? "gold:1.5" : "timber:0.75")).box(-27, 33, 0, 26, 34, 3, "timber:2.25"); add(n, solidify(g), 172, 35, 1); sign(n, ["勝ち星", "octocat　★★★", "hubot　★★", "monalisa　★"], 46, 28, 172, 51.5, 3.2, { bg: "#2e2c3f", ink: "#f2c14e", size: 58 }); }
  add(w, solidify(F.roomDoor()), 58, 0, 1); add(w, solidify(pegs()), 4, 24, 1); lampOn(r, w, 90, 36); lampOn(r, e, 92, 36);
  // 見守る人の席と、幽霊
  put(r, gallery(Z, 30), 0, T); r.g.add(many(solidify(bench(30, "plum")), [[46, 5, 32], [162, 5, 32]]));
  const seen = [ghost({ species: "dog", outfit: "merchant", hat: "none", hair: "short", hairColor: "chestnut", skin: "fair", eye: "dark" }, drift), ghost({ species: "human", outfit: "navigator", hat: "none", hair: "bun", hairColor: "ink", skin: "olive", eye: "dark" }, drift)];
  seen.forEach((o, i) => put(r, o, [40, 160][i], 33, [0.3, -0.25][i], 5)); r.ticks = [t => seen.forEach((o, i) => { o.position.y = 5 + Math.sin(t * 1.1 + i * 2) * 1.2; })];
  // 卓。12 の席のうち 3 つは立っている人の分で、椅子は 9 脚。左の壁の 2 脚は、人が増えたときの分
  put(r, moonRug(), cx, cz); put(r, moonTable(), cx, cz); r.fire.push([r.g, cx, 30, cz - 4, 17]);
  const slot = (k, R, turn = Math.PI, s = 0) => { const a = (k * Math.PI) / 6; return [cx + Math.sin(a) * R, s, cz + Math.cos(a) * R, a + turn]; }, stand = [5, 7, 9], chairs = [...Array(12).keys()].filter(k => !stand.includes(k));
  r.g.add(many(solidify(F.chair("red")), chairs.map(k => slot(k, k === 1 ? 47 : 41, Math.PI + (k === 1 ? 0.35 : (hash(k, 4) - 0.5) * 0.2))).concat([[13, 0, 82, 1.5], [14, 0, 105, 1.7]]))); r.g.add(many(solidify(card()), [...Array(12).keys()].map(k => slot(k, 21.5, (hash(k, 8) - 0.5) * 0.3, 17))));
  SMALL.forEach((f, i) => put(r, card(f), cx + (i - 1) * 9.5, cz + 11 - Math.abs(i - 1) * 2, (1 - i) * 0.12, 17));
  put(r, ballot(), 183, 92, -0.25);
  place(r.g, barrel(), 188, 0, 190, 0.3); place(r.g, barrel(), 171, 0, 194, 0.9); { const g = new Grid(-9, 0, -6, 9, 6, 6); g.box(-8, 0, -5, 7, 0, 4, "timber:2.25"); for (const [x, z] of [[-6, -3], [0, -1], [-4, 2]]) F.mug(g, x, 1, z); put(r, g, 187, 190, 0.2, 16); }
  put(r, F.plant(2), 16, 192); r.lights.push([cx, 50, cz, 1.25], [cx, 62, 56, 0.45]);
  r.people = stand.map(k => { const [x, , z, a] = slot(k, 40); return [x / T, z / T, a]; }); r.people.push([164 / T, 96 / T, 1.5]); return r;
}

// ───── 工房の 3 段目の部屋（案）: 試作室 ─────

// 空飛ぶ舟の試作の形。図面・模型・実物を、同じ式から作る。x は翼の向き、z は舳先の向き。翼は艫へ寄せ、腰かけを上から見せる
const plan = z => (z > 0 ? 1 - (z / 36) ** 2.6 : 1 - (Math.abs(z) / 36) ** 4 * 0.4), SPAN = 58, BAY = 9, AFT = -11;
const lead = x => AFT + 13 - Math.round((Math.abs(x) / SPAN) ** 3 * 9), trail = x => { const a = Math.max(0, Math.abs(x) - 4); return AFT - 20 + Math.round((a / SPAN) ** 2 * 9 + Math.sin(((a % BAY) / BAY) * Math.PI) * 3.4); };
const inHull = (x, z) => Math.abs(z) < 36 && Math.abs(x) < 12 * plan(z), inWing = (x, z) => Math.abs(x) < SPAN && z >= trail(x) && z <= lead(x), inTail = (x, z) => z > -50 && z < -39 + Math.abs(x) * 0.2 && Math.abs(x) < 17;
const inCraft = (x, z) => inHull(x, z) || inWing(x, z) || inTail(x, z);

// 組みかけの空飛ぶ舟。左の翼は布を張り終え、右の翼と艫は骨のまま。架台に載せる
function airboat(c) {
  const out = new THREE.Group(), g = new Grid(-62, 0, -52, 62, 58, 44);
  for (const z of [-20, 14]) { g.box(-19, 0, z, 18, 2, z + 4, (_, y) => (y === 2 ? "timber:1.75" : "timber:1")); for (const s of [-1, 1]) { line(g, [s > 0 ? 14 : -16, 3, z + 1], [s > 0 ? 9 : -11, 19, z + 1], 3, "timber:1.5"); line(g, [s > 0 ? 3 : -4, 3, z + 1], [s > 0 ? 9 : -10, 12, z + 1], 2, "timber:1"); g.box(s > 0 ? 8 : -12, 17, z, s > 0 ? 11 : -9, 20, z + 4, "red:1.25"); } }
  for (const x of [-7, 4]) g.box(x, 0, -28, x + 2, 1, 27, "timber:0.75");
  // 船体。舳先の側だけ板を張り、艫の側は肋材を見せる
  for (let z = -36; z < 37; z++) {
    const t = z / 36, keel = 11 + Math.round(Math.max(0, t - 0.5) ** 2 * 30), top = 25 + Math.round(t > 0 ? t * t * 8 : t * t * 4);
    for (let y = keel; y <= top; y++) {
      const n = Math.round(12 * plan(z) * (0.4 + 0.6 * Math.min(1, (y - keel + 2) / 9))), row = Math.floor((y - 11) / 3), planked = z > -4 - Math.floor(hash(row, 5) * 5) * 4, rib = mod(z, 7) < 2;
      if (n < 1) continue;
      for (const s of [-1, 1]) {
        const at = k => (s > 0 ? n - 1 - k : -n + k);
        if (y > top - 2) g.set(at(0), y, z, "timber:2.6").set(at(1), y, z, "timber:2.25");
        else if (planked) g.set(at(0), y, z, y > top - 5 ? `${c}:2` : mod(y - 11, 3) === 0 ? "timber:1" : `timber:${q(1.75 + (hash(row, (z + 40) >> 4) - 0.5) * 0.6)}`).set(at(1), y, z, "timber:1.25");
        else if (rib) g.set(at(0), y, z, "timber:2.5").set(at(1), y, z, "timber:2").set(at(2), y, z, "timber:1.75");
        else if (y === top - 7) g.set(at(1), y, z, "timber:2");
      }
      if (y === keel + 1 && (planked || rib)) g.box(-n + 1, y, z, n - 2, y, z, "timber:1.5");
      if (y === keel + 4 && z > -9 && z < 24) g.box(-n + 2, y, z, n - 3, y, z, `deck:${mod(z, 5) === 0 ? 0.75 : 2}`);
    }
    g.box(-1, keel - 1, z, 0, keel, z, "timber:1");
  }
  // 腰かけと舵輪
  g.box(-1, 28, 33, 0, 30, 41, "timber:1.25").box(-6, 16, 6, 5, 18, 11, "leather:1.75").box(-6, 19, 5, 5, 26, 6, "leather:1.5").box(-1, 16, 21, 0, 24, 21, "timber:1.5"); for (let k = 0; k < 28; k++) { const a = (k / 28) * Math.PI * 2; g.set(Math.round(Math.cos(a) * 4.4 - 0.5), 26 + Math.round(Math.sin(a) * 4.4), 20, "gold:2"); }
  // 翼。桁 2 本に肋を渡す。張り終えた側は、布の下に肋の筋が浮く
  const lift = x => 45 + Math.round((Math.abs(x + 0.5) / SPAN) ** 1.4 * 7), bend = z => (z > 9 || z < -13 ? 0 : z > 4 || z < -7 ? 1 : 2);
  for (const x of [-10, 8]) for (const e of [-1, 1]) line(g, [x, 25, AFT + e * 9], [x < 0 ? -7 : 5, 45, AFT + e * 7], 2, "timber:1.5");
  for (let x = -SPAN; x < SPAN; x++) {
    const y = lift(x), a = Math.max(0, Math.abs(x + 0.5) - 4), bay = Math.floor(a / BAY), rib = (a > 0 && a % BAY < 1.6) || Math.abs(x + 0.5) > SPAN - 1.5, cloth = x < 13;
    for (const z of [AFT + 7, AFT - 7]) g.box(x, y - 1, z, x, y, z + 1, "timber:1.5");
    for (let z = trail(x + 0.5); z <= lead(x + 0.5); z++) {
      const h = y + bend(z - AFT), hem = z >= lead(x + 0.5) - 1;
      if (cloth) g.box(x, h, z, x, h + (rib ? 1 : 0), z, hem ? "cream:2.75" : bay === 4 && x < 0 ? `cream:${rib ? 3 : 2.5}` : `${c}:${rib ? 2.5 : q(1.9 + (hash(bay, (z + 60) >> 3, 2) - 0.5) * 0.4)}`);
      else if (rib || hem) g.box(x, h, z, x, h + 1, z, rib ? "timber:2.6" : "timber:2.25");
    }
  }
  // 尾と舵
  for (let x = -17; x < 17; x++) for (let z = -50; z < -36; z++) if (inTail(x + 0.5, z)) g.set(x, 30, z, !inTail(x + 0.5 + Math.sign(x + 0.5), z) || !inTail(x + 0.5, z - 1) || mod(Math.abs(x + 0.5), 8) < 1 ? "timber:2.25" : "cream:2.5");
  for (let y = 26; y < 47; y++) for (let z = -51; z < -37; z++) { const e = Math.hypot((z + 37) / 14, Math.max(0, y - 34) / 13); if (e < 1) g.box(-1, y, z, 0, y, z, e > 0.86 || y === 26 || z === -38 ? "timber:2.25" : mod(y, 7) === 0 ? "timber:2" : `${c}:1.75`); }
  g.box(-2, 26, -40, 1, 29, -35, "timber:1.5"); out.add(solidify(g));
  // 舳先の羽根車。ゆっくり回して、動きを確かめている
  const f = new Grid(-20, -20, -2, 20, 20, 5);
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const px = dy, py = -dx; for (let i = 2; i < 19; i++) for (let j = 0; j < 7; j++) { const x = dx * i + px * j + (dx < 0 || px < 0 ? -1 : 0), y = dy * i + py * j + (dy < 0 || py < 0 ? -1 : 0); if (j === 0) f.box(x, y, 0, x, y, 1, "timber:2.25"); else if (i > 4) f.set(x, y, 0, j === 6 || mod(i, 5) === 4 || i === 18 ? "timber:1.75" : i > 13 ? `${c}:2.25` : "cream:2.75"); } }
  f.box(-2, -2, -2, 1, 1, 2, "gold:1.5").box(-1, -1, 3, 0, 0, 4, "gold:2.5"); const fan = solidify(f); fan.position.set(0, 29, 42); out.add(fan); out.tick = t => { fan.rotation.z = -t * 0.5; };
  return out;
}
const cog = (g, cx, cy, z, r, teeth, c, d = 3) => { for (let x = -r - 2; x < r + 2; x++) for (let y = -r - 2; y < r + 2; y++) { const p = Math.hypot(x + 0.5, y + 0.5), t = mod((Math.atan2(y + 0.5, x + 0.5) * teeth) / (Math.PI * 2), 1) < 0.5; if (p < r + (t ? 1.6 : 0) && (p > r * 0.6 || p < r * 0.34 || Math.min(Math.abs(x + 0.5), Math.abs(y + 0.5)) < 1)) g.box(cx + x, cy + y, z, cx + x, cy + y, z + d - 1, `${c}:${p > r - 1 ? 2.25 : p < 1.5 ? 0.75 : 1.5}`); } };
// 部品の棚。下から、巻いた布と縄、歯車と滑車、引き出し
function rack(c) {
  const g = new Grid(-1, 0, 0, 54, 64, 16), roll = (cx, cy, m) => { for (let x = -4; x < 4; x++) for (let y = -4; y < 4; y++) { const p = Math.hypot(x + 0.5, y + 0.5); if (p < 4.2) g.box(cx + x, cy + y, 2, cx + x, cy + y, 14, p < 1.2 ? "timber:0.75" : `${m}:${p > 3 ? 2 : p > 2 ? 1.25 : 2.25}`); } };
  g.box(0, 2, 0, 51, 56, 0, (x, y) => `timber:${mod(y, 9) === 0 ? 0.25 : 0.75}`);
  for (const y of [2, 21, 39, 55]) g.box(0, y, 0, 51, y + 1, 13, (_, b, z) => (z === 13 ? "timber:2.5" : b === y ? "timber:1" : "timber:2"));
  for (const x of [0, 25, 50]) g.box(x, 0, 0, x + 1, 56, 13, (_, y, z) => (z === 13 ? "timber:2.25" : "timber:1.25"));
  roll(7, 8, c); roll(16, 8, "cream"); roll(11, 15, "rose"); roll(20, 15, c);
  for (const [cx, cy, m] of [[34, 11, "rope"], [43, 9, "rope"]]) for (let x = -7; x < 7; x++) for (let y = -7; y < 7; y++) { const p = Math.hypot(x + 0.5, y + 0.5); if (p > 2.6 && p < (cx < 40 ? 6.6 : 5)) g.box(cx + x, cy + y, 4, cx + x, cy + y, cx < 40 ? 9 : 12, `${m}:${mod(Math.floor(p), 2) ? 1.5 : 2.5}`); }
  cog(g, 8, 30, 4, 6, 9, "gold", 4); cog(g, 19, 28, 7, 4, 7, "bronze", 4); cog(g, 33, 29, 5, 5, 8, "steel", 4); for (let k = 0; k < 2; k++) disc(g, 42 + k * 5, 7, 2.4, 23, 31 - k * 3, (_, y) => (y > 29 - k * 3 ? "gold:1.5" : k ? "green:1.75" : "rose:2"));
  for (let k = 0; k < 6; k++) { const x = 3 + k * 8 + (k > 2 ? 1 : 0); g.box(x, 41, 2, x + 6, 48, 12, (a, y, z) => (z < 12 ? "timber:1.25" : a === x || a === x + 6 || y === 41 || y === 48 ? "timber:1.5" : "hide:2")).box(x + 2, 44, 13, x + 4, 45, 13, "gold:2"); }
  g.box(6, 57, 3, 20, 62, 12, (x, y, z) => (y === 62 ? "hide:2.25" : z === 12 && mod(x, 7) === 0 ? "timber:1" : "hide:1.5")); return g.box(30, 57, 4, 47, 59, 10, "timber:1.5").box(33, 60, 5, 44, 61, 9, `${c}:1.75`);
}
// 窓の下の材木。長さをそろえずに積む
function lumber() {
  const g = new Grid(0, 0, 0, 56, 16, 14); for (const x of [6, 44]) g.box(x, 0, 0, x + 3, 2, 12, "timber:0.75");
  for (let j = 0; j < 4; j++) for (let k = 0; k < (j === 3 ? 2 : 3); k++) { const a = Math.floor(hash(j, k, 3) * 6), b = 55 - Math.floor(hash(k, j, 7) * 9), lv = 1.6 + hash(j, k) * 0.8; g.box(a, 3 + j * 3, k * 4, b, 5 + j * 3, k * 4 + 3, (x, y) => (x === a || x === b ? "hide:2.75" : `timber:${q(y === 5 + j * 3 ? lv + 0.4 : lv - 0.3)}`)); } return g;
}
// 作業台。万力と、試作の模型
function workbench(c) {
  const g = new Grid(-2, 0, 0, 60, 34, 26);
  g.box(0, 14, 0, 56, 17, 20, (x, y, z) => (y === 17 ? `timber:${mod(z, 7) === 6 ? 1.5 : q(2.25 + (hash(Math.floor(z / 7), x >> 3) - 0.5) * 0.4)}` : "timber:1.25")).box(3, 3, 2, 53, 4, 17, "timber:1.75");
  for (const x of [1, 52]) for (const z of [1, 16]) g.box(x, 0, z, x + 3, 13, z + 3, "timber:1.5");
  g.box(9, 5, 5, 22, 11, 15, (x, y, z) => (y === 11 ? "hide:2.25" : mod(y, 3) === 0 ? "hide:1" : "hide:1.75")).box(29, 5, 6, 35, 9, 14, `${c}:1.5`).box(37, 5, 5, 46, 10, 13, "slate:1.25");
  g.box(4, 12, 21, 13, 19, 22, "steel:1.25").box(4, 16, 18, 13, 19, 20, "steel:1.75").box(8, 14, 23, 9, 15, 24, "steel:2.25").box(5, 14, 25, 12, 14, 25, "steel:2.5");
  for (let x = -12; x < 12; x++) for (let z = -10; z < 8; z++) { const X = (x + 0.5) * 5, Z = (z + 0.5) * 5; if (inHull(X, Z)) g.box(38 + x, 21, 10 + z, 38 + x, 23, 10 + z, "timber:2.25"); if (inWing(X, Z)) g.set(38 + x, 27, 10 + z, Math.abs(x + 0.5) > 7 && Math.abs(x + 0.5) < 9 ? "cream:2.75" : `${c}:2`); if (inTail(X, Z)) g.set(38 + x, 24, 10 + z, "cream:2.5"); }
  g.box(37, 18, 6, 38, 20, 12, "gold:1.5"); for (const x of [36, 39]) g.box(x, 24, 9, x, 26, 9, "timber:1.5"); F.mug(g, 20, 18, 12); return g.box(50, 18, 5, 53, 24, 8, (_, y) => (y > 22 ? "hide:2.5" : "rose:1.75"));
}
// 工具の壁。1 本だけ使っている最中で、形の線だけが残る
function tools(c) {
  const g = new Grid(-1, -1, 0, 53, 36, 5);
  g.box(0, 0, 0, 51, 33, 1, (x, y) => (Math.min(x, 51 - x, y, 33 - y) < 2 ? "timber:2.25" : mod(x, 5) === 2 && mod(y, 5) === 2 ? "timber:0" : "timber:1"));
  for (let x = 9; x < 28; x++) { const lo = 22 + Math.floor((x - 9) / 5); g.box(x, lo, 2, x, 28, 2, (_, y) => (y === lo && mod(x, 2) ? "steel:1.25" : "steel:2.5")); } g.box(4, 21, 2, 8, 29, 3, (x, y) => (x === 6 && y > 23 && y < 27 ? null : "hide:2"));
  g.box(34, 11, 2, 35, 25, 3, "hide:2.25").box(30, 25, 2, 39, 29, 4, "steel:1.5"); g.box(43, 9, 2, 44, 29, 2, "steel:2.5").box(43, 9, 2, 49, 10, 2, "steel:2.25");
  ["red", c, "gold"].forEach((m, i) => g.box(5 + i * 5, 12, 2, 7 + i * 5, 18, 3, `${m}:1.75`).box(5 + i * 5, 5 + i, 2, 6 + i * 5, 11, 2, "steel:2.5"));
  for (let x = 22; x < 30; x++) for (let y = 4; y < 19; y++) { const has = (a, b) => (b > 12 ? Math.hypot(a - 25.5, b - 15) < 3.6 : Math.abs(a - 25.5) < 1.6 && b > 4); if (has(x, y) && !(has(x + 1, y) && has(x - 1, y) && has(x, y + 1) && has(x, y - 1))) g.set(x, y, 1, "cream:2"); } return g;
}
// 図面台。実物と同じ形を、紺の紙に描く
function drafting(c) {
  const g = new Grid(-27, 0, -18, 28, 52, 18);
  for (const x of [-20, 17]) { line(g, [x, 0, 9], [x, 30, -9], 3, "timber:1.25"); line(g, [x, 0, -15], [x, 24, -3], 3, "timber:1"); } g.box(-18, 7, 3, 17, 8, 5, "timber:1.5");
  for (let x = -25; x < 25; x++) line(g, [x, 13, 11], [x, 39, -11], 2, t => {
    const X = (x + 0.5) * 2.9, Z = (0.5 - t) * 100 - 3, e = Math.min(25 - Math.abs(x + 0.5), t * 34, (1 - t) * 34);
    return e < 2 ? "timber:2.5" : e < 4 ? "cream:2.75" : inCraft(X, Z) ? (Math.abs(x + 0.5) < 1 ? "sea:2" : "cream:3") : mod(x, 6) === 0 || mod(Math.round(t * 34), 6) === 0 ? "navy:2.75" : "navy:2";
  });
  g.box(-24, 11, 12, 23, 12, 15, "timber:2").box(-14, 13, 13, -3, 13, 13, "red:2").box(2, 13, 14, 11, 13, 14, "gold:2");
  line(g, [21, 38, -12], [24, 47, -8], 2, "gold:1.5"); line(g, [24, 47, -8], [18, 46, 0], 2, "gold:1.75"); return g.box(15, 43, -1, 20, 45, 4, `${c}:1.5`).box(16, 42, 0, 19, 42, 3, "glow:2");
}
// のこぎり台。切りかけの板
function sawhorse() {
  const g = new Grid(-26, 0, -10, 26, 28, 18);
  for (const x of [-15, 10]) { g.box(x - 1, 12, -6, x + 2, 14, 5, "timber:1.5"); for (const z of [-8, 7]) line(g, [x, 0, z], [x, 12, z > 0 ? 2 : -3], 2, "timber:1.25"); }
  g.box(-24, 15, -4, 23, 16, 3, (x, y, z) => (x === 17 && z > -2 ? null : y === 16 ? `hide:${mod(z + (hash(x >> 4) > 0.5 ? 1 : 0), 4) === 0 ? 2 : 2.5}` : "hide:1.5")); return g.box(17, 13, -1, 17, 20, 9, (_, y, z) => (y > 13 + z * 0.3 ? "steel:2.5" : null)).box(16, 16, 10, 18, 22, 13, (_, y, z) => (y > 17 && y < 21 && z === 11 ? null : "red:1.5"));
}
// 大きな引き戸。仕上がった物を外へ出す
function bigDoor(c) {
  const g = new Grid(-6, 0, 0, 72, 74, 7);
  g.box(0, 0, 1, 63, 60, 2, (x, y) => `timber:${mod(x, 8) === 0 ? 1 : q(1.75 + (hash(x >> 3, y >> 4) - 0.5) * 0.5)}`); for (const [a, b, x, y] of [[0, 0, 63, 4], [0, 56, 63, 60], [0, 0, 4, 60], [59, 0, 63, 60]]) g.box(a, b, 3, x, y, 4, `${c}:1.5`);
  line(g, [5, 5, 3], [56, 53, 3], 3, `${c}:1.75`); g.box(-5, 64, 1, 70, 66, 3, iron).box(56, 25, 5, 57, 37, 5, "gold:2"); for (const x of [10, 52]) { cog(g, x, 66, 3, 4, 8, "steel", 3); g.box(x - 1, 58, 5, x, 63, 5, "steel:1.5"); } return g;
}
export function trial({ color: c = "sea" } = {}) {
  const W = 8, D = 8, H = 88, r = base(W, D, "工房の 3 段目の部屋（案）"), Z = D * T, cx = 92, cz = 106; r.h = H;
  const skin = posts => (u, y) => { const h = hash(u >> 3, y >> 2, 4); return y < 18 ? planks(u, y) : y < 20 ? "timber:2.25" : y > H - 6 ? "timber:1.5" : posts.some(p => u >= p && u < p + 4) ? `timber:${posts.includes(u) ? 0.75 : 1.5}` : `lime:${h > 0.8 ? 2.5 : h < 0.16 ? 2 : 2.25}`; };
  const chips = (x, z) => Math.hypot(x - 152, (z - 154) * 1.5) < 26 && hash(x >> 1, z >> 1, 6) > 0.9;
  floor(r.g, [[0, 1, W, D - 1]], (x, z) => (chips(x, z) ? "hide:2.5" : wood(x, z)));
  const n = wall(r, "N", 0, T, Z, skin([0, 60, 118, 180]), { h: H, windows: [[72, 34, 14, 32], [91, 34, 14, 40], [110, 34, 14, 32]] }), e = wall(r, "E", Z, T, Z - T, skin([0, 157]), { h: H }), w = wall(r, "W", 0, Z, Z - T, skin([0, 80, 157]), { h: H });
  add(n, solidify(tools(c)), 126, 30, 1); lampOn(r, n, 152, 68); add(w, solidify(F.banner(c, 44)), 118, 36, 1); lampOn(r, w, 62, 44); add(e, solidify(bigDoor(c)), 40, 0, 1); lampOn(r, e, 124, 44);
  put(r, rack(c), 5, T + 1); put(r, lumber(), 64, T + 2); put(r, workbench(c), 122, T + 1);
  const s = airboat(c); put(r, s, cx, cz); r.ticks = [s.tick];
  put(r, drafting(c), 34, 140, 0.55); put(r, sawhorse(), 152, 152, 0.2); doorway(r, 4.3, D);
  // 巻いた図面を立てる桶
  { const g = new Grid(-8, 0, -8, 8, 34, 8); disc(g, 0, 0, 6, 0, 12, (x, y) => (y === 3 || y === 10 ? iron : `timber:${mod(x, 3) ? 1.75 : 1}`)); [[-3, 0, 30], [2, -2, 26], [1, 3, 22], [-2, -4, 24]].forEach(([x, z, h], i) => disc(g, x, z, 1.8, 11, h, (_, y) => (y === h - 8 ? "red:2" : i === 1 ? "sea:2.5" : "cream:2.75"))); put(r, g, 12, 100); }
  r.lights.push([cx, 74, 130, 1.1], [150, 52, 52, 0.6], [34, 52, 150, 0.5]);
  r.people = [[164, 128, -0.1], [68, 152, -1.1], [150, 56, 0.5], [128, 116, 0.2]].map(([x, z, a]) => [x / T, z / T, a]); return r;
}

// ───── 屋内の喫煙所（案） ─────

// 灰の壺と煙管の看板は、屋外の喫煙所（extras.js）と同じ形
const urn = (g, cx, cz) => { for (let y = 1; y < 20; y++) { const r = y < 3 ? 5 : y < 6 ? 3 : y < 16 ? 3 + (y - 6) * 0.35 : 7; for (let x = -7; x < 7; x++) for (let z = -7; z < 7; z++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < r) g.set(cx + x, y, cz + z, y > 17 && d < 5.5 ? "rope:2.25" : y === 19 ? "bronze:2.5" : y === 15 ? "gold:1.75" : `bronze:${x < 0 ? 1.5 : 1}`); } } };
function pipeSign() {
  const g = new Grid(-14, 0, 0, 14, 30, 4);
  g.box(-13, 0, 0, 12, 17, 1, (x, y) => (x === -13 || x === 12 || y === 0 || y === 17 ? "timber:2.25" : "timber:1")).box(-9, 5, 2, 3, 6, 2, "gold:2").box(3, 5, 2, 7, 10, 2, "hide:2").box(4, 11, 2, 6, 11, 2, "glow:1"); for (const [x, y] of [[4, 13], [5, 14], [5, 15], [4, 16]]) g.set(x, y, 2, "cream:2.5");
  for (const x of [-9, 8]) for (let y = 18; y < 29; y++) g.set(x + (mod(y, 4) < 2 ? 0 : 1), y, 0, "slate:1.25"); return g;
}
const ARC = 21, SPRING = 31, arcs = list => list.flatMap(c => Array.from({ length: ARC * 2 }, (_, i) => [c - ARC + i, c - ARC + i, 4, Math.floor(SPRING + Math.sqrt(ARC * ARC - (i + 0.5 - ARC) ** 2)) - 1]));
// 柱廊の飾り。アーチの縁、丸い柱、欄干、瓦、つた
function loggia(len, arches, posts, H) {
  const g = new Grid(-2, 0, -14, len + 2, H + 6, 6), near = (x, d) => posts.some(p => Math.abs(x - p) < d);
  for (const c of arches) for (let x = -ARC - 4; x < ARC + 4; x++) for (let y = 0; y < ARC + 4; y++) { const d = Math.hypot(x + 0.5, y + 0.5), k = mod(Math.floor((Math.atan2(y + 0.5, x + 0.5) * 13) / Math.PI), 2); if (d >= ARC && d < ARC + 4) g.box(c + x, SPRING + y, 1, c + x, SPRING + y, Math.abs(x + 0.5) < 3 ? 3 : 2, `lime:${Math.abs(x + 0.5) < 3 ? 2.75 : k ? 2.6 : 2.25}`); }
  for (const p of posts) { disc(g, p, -3.5, 4.4, 5, 27, x => `lime:${x < p - 1 ? 2.75 : x > p + 1 ? 1.75 : 2.25}`); disc(g, p, -3.5, 5.9, 4, 6, "lime:2.5"); disc(g, p, -3.5, 5.6, 26, 27, "lime:1.75"); g.box(Math.floor(p) - 6, 28, -9, Math.floor(p) + 6, 30, 2, (_, y) => `lime:${y === 30 ? 2 : 2.75}`); }
  g.box(4, 18, -6, len - 5, 20, 0, (x, y) => (near(x, 5) ? null : y === 20 ? "lime:2.75" : "lime:1.75")); for (let x = 12; x < len - 8; x += 7) if (!near(x, 7)) for (let y = 4; y < 18; y++) disc(g, x, -3, y < 6 || y > 15 ? 2.4 : y < 12 ? 2 + Math.sin(((y - 6) / 6) * Math.PI) * 0.6 : 1.4, y, y, y < 6 || y > 15 ? "lime:2.5" : "lime:2.25");
  for (let x = -2; x < len + 2; x++) { const m = Math.abs(mod(x, 8) - 3.5); g.box(x, H + 1, -13, x, H + (m < 2 ? 4 : m < 3 ? 3 : 2), 3, (_, y, z) => `red:${mod(z + 13, 6) === 0 ? 1 : q((m < 2 ? 2.1 : 1.5) + (hash(x >> 3, (z + 13) / 6 | 0, 3) - 0.5) * 0.4)}`); }
  return g;
}
const vine = (g, x0, top, len, w) => { for (let y = top; y > top - len; y--) { const s = (1 - (top - y) / len) * w + hash(y >> 1, x0) * 2.5; for (let x = Math.floor(x0 - s); x <= x0 + s; x++) { const h = hash(x >> 1, y >> 1, 5); if (h > 0.22) g.box(x, y, 1, x, y, h > 0.6 ? 3 : 2, h > 0.93 ? "rose:2.25" : `grass:${q(1 + h * 1.4)}`); } } };
const bucket = (g, x, z, y0, c, fill) => { for (let y = 0; y < 10; y++) disc(g, x, z, 3.6 + y * 0.17, y0 + y, y0 + y, (a, _, b) => (y > 7 && Math.hypot(a + 0.5 - x, b + 0.5 - z) < 3.9 ? (y === 8 ? fill : null) : y === 2 || y === 7 ? "slate:1.5" : `${c}:${a < x ? 2 : 1.5}`)); for (let k = -4; k < 5; k++) g.set(Math.floor(x + k), y0 + 10 + Math.round(Math.sqrt(20 - k * k) * 0.8), Math.floor(z), "slate:1.75"); };
export function veranda() {
  const W = 7, D = 6, H = 60, r = base(W, D, "屋内の喫煙所（案）"), X = W * T, Z = D * T, cx = 80, cz = 82; r.h = H;
  const skin = (u, y) => (y > H - 4 ? "lime:2.75" : y === H - 4 ? "lime:1.5" : lime(u, y, 5, 2)), house = (u, y) => (y < 14 ? lime(u, y, 5, 1.6) : y < 16 ? "lime:2.75" : y > H - 5 ? "timber:1.5" : `lime:${q(2.4 + (hash(u >> 3, y >> 2, 2) - 0.5) * 0.4)}`);
  // 真ん中は、屋外の喫煙所と同じ輪に敷いた石。まわりは四角い石
  floor(r.g, [[0, 1, W, D - 1]], (x, z) => {
    const a = x - cx, b = z - cz, d = Math.hypot(a, b), n = Math.floor(d / 9), p = ((Math.atan2(b, a) + Math.PI) * d) / 15 + n * 0.4, k = Math.floor(p), j = Math.floor(z / 12), u = x + (j & 1) * 9;
    if (d > 47) return mod(z, 12) === 0 || mod(u, 18) === 0 ? "stone:1.25" : `stone:${q(2.1 + (hash(Math.floor(u / 18), j, 4) - 0.5) * 0.6)}`;
    return d > 45 ? "lime:2" : mod(Math.floor(d), 9) === 0 || (d > 9 && (p - k) * 15 < 1.5) ? "stone:0.75" : `stone:${q(1.6 + (hash(n, k, 4) - 0.5) * 0.8)}`;
  });
  const n = wall(r, "N", 0, T, X, skin, { h: H, niches: [...arcs([29, 80, 131]), [50, 58, 4, 30], [101, 109, 4, 30]] }), e = wall(r, "E", X, T, Z - T, skin, { h: H, niches: [...arcs([30, 85]), [51, 63, 4, 30]] }), w = wall(r, "W", 0, Z, Z - T, house, { h: H });
  { const g = loggia(X, [29, 80, 131], [54.5, 105.5], H); vine(g, 4, H - 1, 34, 5); vine(g, 105, H - 1, 22, 4); vine(g, 156, H - 1, 42, 5); add(n, solidify(g), 0, 0, 0); add(n, solidify(pipeSign()), 80, 28, -3); }
  { const g = loggia(Z - T, [30, 85], [57.5], H); vine(g, 58, H - 1, 24, 5); add(e, solidify(g), 0, 0, 0); }
  add(w, solidify(F.roomDoor()), 43, 0, 1); lampOn(r, w, 68, 34); { const g = new Grid(-14, -9, 0, 14, 9, 3); g.box(-13, -8, 0, 12, 7, 1, (x, y) => (x === -13 || x === 12 || y === -8 || y === 7 ? "timber:2.25" : "timber:1")); add(w, solidify(g), 92, 36, 1); sign(w, ["吸わない人も", "どうぞ"], 22, 12, 92, 36, 3.2, { bg: "#5c3e31", ink: "#f6f0e2", size: 34 }); }
  // 灰の壺 3 つと、火消しの砂の桶
  const spots = [[80, 60], [46, 100], [118, 96]], g = new Grid(0, 0, T, X, 28, Z); for (const [x, z] of spots) urn(g, x, z); g.box(3, 0, 32, 15, 5, 63, (x, y) => (y === 5 ? "timber:2.25" : mod(x, 12) < 3 ? "timber:1.25" : null)); [38, 48, 58].forEach((z, i) => bucket(g, 9, z, 6, "red", i === 1 ? "water:2" : "deck:2.5")); put(r, g, 0, 0);
  for (const [k, x, z] of [[1, 147, 42], [3, 14, 126]]) put(r, F.plant(k), x, z);
  { const b = new Grid(0, 0, 0, 38, 26, 13); b.box(0, 0, 0, 36, 10, 11, (x, y, z) => (y === 10 ? (x > 1 && x < 35 && z > 1 && z < 10 ? "soil:1" : "lime:2.75") : lime(x + z, y, 5, 1.6))); for (let i = 0; i < 7; i++) { const x = 4 + i * 5, z = 4 + mod(i * 3, 4), h = 4 + mod(i * 5, 4); [[0, 0, h], [-2, 1, h - 2], [2, 0, h - 3], [1, -2, h - 2], [-1, 2, h - 3]].forEach(([a, c, k], l) => b.box(x + a, 11, z + c, x + a, 10 + k, z + c, `grass:${1.25 + l * 0.25}`)); if (i % 2) b.box(x - 1, 11 + h, z, x, 12 + h, z, "rose:2.25"); } put(r, b, 121, 121); }
  r.smoke = E.smoke(spots.map(([x, z]) => [x, 22, z])); r.g.add(r.smoke); r.ticks = [t => r.smoke.tick(t)]; r.lights.push([80, 46, 90, 0.8], [24, 40, 70, 0.4]);
  r.people = [[58, 62, 0.8], [102, 62, -0.6], [67, 107, -1.1], [138, 104, -1]].map(([x, z, a]) => [x / T, z / T, a]); return r;
}

// ───── 住宅街の個人の部屋（海の部屋・森の部屋） ─────

// 間取りと飾りの置き場所は、どの部屋も同じ。床に置く物は [x, z]、壁の物は [壁の横, 高さ]
const SPOT = { bed: [21, 24], warm: [94, 24], mirror: [131, 24], hang: [152, 40], desk: [4, 96], rug: [86, 110], nest: [139, 92], chest: [138, 138], rods: [13, 149] };
const leafy = (x, y, z) => { const h = hash(x >> 1, y >> 1, z >> 1); return `${h > 0.5 ? "green" : "grass"}:${q(1.1 + hash(x >> 2, y >> 1, z >> 2) * 1.3)}`; }, bark = (x, y, z) => `timber:${q(1.25 + (hash(x >> 1, y >> 3, z >> 1) - 0.5) * 0.9)}`;
const ring = (g, x0, x1, y0, y1, f) => { for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) f(x, y); };
// 魚拓。海の部屋はマダイ、森の部屋はマス。釣った魚の形をそのまま壁に残す
function gyotaku(sea) {
  const g = new Grid(-21, 0, 0, 21, 24, 4), rim = sea ? "bronze" : "timber";
  g.box(-20, 0, 0, 19, 21, 2, (x, y, z) => { const e = Math.min(x + 20, 19 - x, y, 21 - y); return e < 2 ? `${rim}:${e ? 1.5 : 2.25}` : z < 2 ? "cream:2.75" : null; });
  ring(g, -16, 13, -9, 10, (x, y) => {
    const t = (x + 16) / 23, body = t < 1 ? (sea ? 6.6 : 3.8) * Math.sin(Math.PI * t ** 0.72) : 0, b = Math.abs(y + 0.5), tail = x > 4 && b < (x - 4) * (sea ? 0.8 : 0.6) + 1 && b > (x - 9) * 0.9;
    const fin = sea ? y > 0 && x > -9 && x < 5 && y < body + 2.5 && mod(x, 2) === 0 : (y > 0 && x > -4 && x < 1 && y < body + 2) || (y < 0 && x > -7 && x < -3 && b < body + 2);
    if (b < body || tail || fin) g.set(x, 11 + y, 2, x === -13 && y === 1 ? "cream:3" : b < body && (x === -9 || (sea ? mod(x + (y & 1), 3) === 0 : hash(x >> 1, y) > 0.7)) ? "slate:2.25" : "slate:0.5");
  });
  return g.box(14, 4, 2, 16, 6, 2, "red:2").box(15, 9, 2, 15, 16, 2, (_, y) => (y === 12 ? null : "slate:1"));
}
// 姿見。枠だけを替える。下の端には床の色を映す
function mirror(sea) {
  const g = new Grid(-20, 0, 0, 20, 66, 10), under = sea ? "deck:1.75" : "timber:1";
  ring(g, -18, 18, 3, 62, (x, y) => {
    const d = y > 40 ? Math.hypot(x + 0.5, y - 40.5) : Math.abs(x + 0.5), e = Math.min(13.5 - d, y - 4);
    if (e >= 0) g.set(x, y, 1, y < 12 ? under : mod(x + y, 23) < 3 ? "mist:3" : "mist:2.25"); else if (e > -4) g.box(x, y, 0, x, y, e > -3 ? 4 : 2, sea ? (mod(x + y, 5) < 2 ? "rope:1.25" : "rope:2.25") : bark(x, y, 0));
  });
  for (const x of [-18, 11]) g.box(x, 0, 0, x + 6, 3, 8, sea ? "bronze:1.5" : "timber:1.5");
  if (sea) ring(g, -8, 8, 54, 65, (x, y) => { const d = Math.hypot(x + 0.5, y - 55), a = Math.atan2(x + 0.5, y - 54); if (d < 9 && y > 54) g.box(x, y, 3, x, y, d < 4 ? 7 : 6, mod(Math.floor(a * 5 + 20), 2) ? "rose:2.75" : "rose:2"); });
  else { ball(g, -13, 54, 4, 5, leafy); ball(g, 15, 44, 4, 4, leafy); ball(g, -17, 30, 4, 3.4, leafy); for (const [x, y] of [[-10, 52], [14, 41], [-15, 57]]) g.box(x, y, 8, x + 1, y + 1, 8, "red:2.25"); line(g, [6, 55, 2], [17, 63, 2], 2, bark(3, 1, 1)); }
  return g;
}
// 上着と帽子の掛け台。着替えて、姿見で確かめる
function hanger(sea) {
  const g = new Grid(-9, 0, -8, 9, 60, 9); disc(g, 0, 0, 5, 0, 1, "timber:1"); disc(g, 0, 0, 1.4, 2, 50, "timber:1.75");
  g.box(-7, sea ? 16 : 10, 1, 6, 38, 5, (x, y, z) => { const a = Math.abs(x + 0.5); return (y > 35 && a > 40 - y + 2) || (z === 5 && a > 5.4) ? null : sea ? (y > 34 ? "cream:2.75" : a < 1 ? "navy:0.75" : z === 5 && a > 1.8 && a < 3.2 && mod(y, 6) < 2 ? "gold:2.25" : `navy:${a > 5 ? 1.5 : 2}`) : y < 12 ? "ochre:2.25" : y > 34 ? "ochre:2" : `green:${mod(x, 4) === 0 ? 1.25 : 1.9}`; });
  if (sea) { disc(g, 0, 0, 6.4, 53, 56, (x, y) => (y === 53 ? "navy:1.5" : "cream:3")); g.box(-4, 52, 5, 3, 52, 8, "dark:1").box(-1, 53, 6, 0, 55, 6, "gold:2.25"); } else { disc(g, 0, 0, 8, 51, 51, (x, _, z) => `ochre:${mod(Math.floor(Math.hypot(x + 0.5, z + 0.5)), 2) ? 1.75 : 2.25}`); disc(g, 0, 0, 4.6, 52, 56, (_, y) => (y === 52 ? "red:1.75" : "ochre:2.25")); }
  return g;
}
// ペットの寝床。海は半分に切った樽、森は切り株。前の縁だけ低くする
function nest(sea) {
  const g = new Grid(-15, 0, -15, 15, 14, 15);
  ring(g, -15, 15, -15, 15, (x, z) => { const d = Math.hypot(x + 0.5, z + 0.5), k = Math.floor((Math.atan2(z, x) + 4) * 4.2), top = (z > 6 ? 4 : 8) + (sea ? 0 : Math.floor(hash(k, 2) * 3)); if (d < 11.5) g.box(x, 0, z, x, d < 9 ? 3 : 4, z, sea ? `red:${d < 9 ? 1.75 : 2.25}` : `grass:${q((d < 9 ? 1.75 : 2.25) + (hash(x >> 1, z >> 1) - 0.5) * 0.5)}`); else if (d < 14) g.box(x, 0, z, x, top, z, (_, y) => (sea ? (y === 2 ? iron : `timber:${mod(k, 2) ? 1.75 : 2.25}`) : y === top ? "hide:2.25" : `timber:${mod(k, 2) ? 1 : 1.6}`)); });
  if (!sea) for (const [x, z] of [[-13, 6], [12, -4]]) { g.box(x - 1, 5, z, x, 9, z + 1, "cream:2.5"); disc(g, x, z + 1, 3, 10, 11, (_, y) => (y === 11 ? "red:2.25" : "red:1.75")); } return g;
}
const SEA = {
  name: "個人の部屋（海の部屋）", chair: () => F.chair("sea"), pet: ["cat", ["hide", "cream"]],
  owner: { species: "cat", outfit: "navigator", hat: "cap", hair: "short", hairColor: "milk", skin: "fair", eye: "sea" },
  skin: H => (u, y) => (y < 22 ? `sea:${mod(u, 8) === 0 ? 0.75 : q(1.6 + (hash(u >> 3, 1) - 0.5) * 0.5)}` : y < 24 ? `rope:${mod(u + y * 2, 6) < 3 ? 2.5 : 1.5}` : y > H - 5 ? "deck:1.5" : `lime:${q(2.4 + (hash(u >> 3, y >> 3, 3) - 0.5) * 0.5)}`),
  floor: (x, z) => `deck:${mod(z, 7) === 0 ? 1 : q(2 + (hash(Math.floor(z / 7), (x + Math.floor(z / 7) * 17) >> 5, 2) - 0.5) * 0.7)}`,
  hole: u => Array.from({ length: 28 }, (_, i) => { const s = Math.sqrt(196 - (i + 0.5 - 14) ** 2); return [u - 14 + i, u - 14 + i, Math.round(43 - s), Math.round(42 + s)]; }),
  // 丸窓。外は海と、遠くの帆
  view() {
    const g = new Grid(-20, 18, -8, 20, 64, 9);
    ring(g, -19, 19, 22, 62, (x, y) => { const d = Math.hypot(x + 0.5, y + 0.5 - 43); if (d < 15 && y < 40) g.set(x, y, -7, y === 39 ? "sea:3" : `sea:${mod(y * 2 + (hash(x >> 2, y >> 1) > 0.5 ? 1 : 0), 5) === 0 ? 2.75 : 2.1}`); if (d >= 14 && d < 18) g.box(x, y, 1, x, y, d > 15 && d < 17 ? 3 : 2, `bronze:${d > 15 && d < 17 ? 2.25 : 1.5}`); });
    g.box(2, 40, -6, 9, 41, -6, "timber:1.5"); for (let k = 0; k < 9; k++) g.box(5, 42 + k, -6, 5 + Math.max(0, 4 - (k >> 1)), 42 + k, -6, "cream:3"); for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + 0.4; g.box(Math.round(Math.cos(a) * 16 - 0.5), 43 + Math.round(Math.sin(a) * 16 - 0.5), 4, Math.round(Math.cos(a) * 16 - 0.5) + 1, 44 + Math.round(Math.sin(a) * 16 - 0.5), 4, "gold:2.25"); }
    return g.box(-13, 20, 1, 12, 21, 7, (_, y) => (y === 21 ? "deck:2.5" : "deck:1.25")).box(-9, 22, 3, -5, 27, 6, (x, y) => (y === 27 ? "hide:2" : "green:2.25")).box(4, 22, 3, 8, 24, 6, "rose:2.5").box(5, 25, 4, 7, 25, 5, "cream:3");
  },
  // 小舟の寝台。帆柱に帆を張り、枕の上の屋根にする
  bed() {
    const g = new Grid(-19, 0, 0, 19, 70, 62), half = z => 17 * Math.sqrt(Math.max(0, 1 - (Math.max(0, z - 32) / 27) ** 2)), has = (x, z) => z >= 0 && z < 59 && Math.abs(x + 0.5) < half(z);
    for (let x = -18; x < 18; x++) for (let z = 0; z < 60; z++) {
      if (!has(x, z)) continue; const top = 13 + Math.round(Math.max(0, z - 36) ** 2 / 60);
      if (!(has(x + 2, z) && has(x - 2, z) && has(x, z + 2))) g.box(x, 1, z, x, top, z, (_, y) => (y === top ? "timber:2.5" : y > top - 3 ? "timber:1.5" : y > top - 6 ? "cream:2.75" : `sea:${mod(y, 3) === 0 ? 0.75 : 1.4}`));
      else if (z < 52) g.box(x, 2, z, x, z > 17 ? 12 : 11, z, (_, y) => (z > 17 ? (mod(z, 9) < 2 ? "cream:2.75" : "navy:2") : "cream:2.5")); else g.box(x, 2, z, x, 14, z, "deck:2");
    }
    g.box(-13, 13, 15, 12, 14, 19, "cream:3").box(-10, 12, 4, 9, 15, 12, (x, y) => (Math.abs(x + 0.5) > 9 || y === 12 ? "sea:2.5" : "cream:3")).box(-1, 12, 0, 0, 67, 1, "timber:1.75").box(-17, 61, 1, 16, 62, 2, "timber:2");
    for (let x = -16; x < 16; x++) for (let y = 34 + Math.round(((x + 0.5) / 16) ** 2 * -3); y < 61; y++) { const z = 2 + Math.round(Math.sin(((y - 31) / 30) * Math.PI) * 5 * (1 - ((x + 0.5) / 22) ** 2)); g.box(x, y, z - 1, x, y, z, mod(Math.floor((x + 16) / 5.4), 2) ? "red:2" : "cream:2.75"); }
    for (let k = 0; k < 10; k++) g.box(1 + k, 64 + (k >> 2), 1, 1 + k, 67 - (k >> 2), 1, "red:2.25"); return line(g, [0, 60, 7], [0, 21, 56], 1, "rope:2.25");
  },
  // 鉄の丸い暖炉。煙突は曲げて壁へ抜く
  warm() {
    const g = new Grid(-16, 0, 0, 17, 50, 28);
    g.box(-14, 0, 0, 13, 1, 25, (x, _, z) => (mod(x, 7) === 0 || mod(z, 7) === 0 ? "stone:0.75" : `stone:${q(2 + (hash(Math.floor(x / 7), Math.floor(z / 7)) - 0.5) * 0.6)}`)); for (const x of [-7, 5]) for (const z of [6, 17]) g.box(x, 2, z, x + 1, 5, z + 1, "slate:0.75");
    for (let y = 5; y < 23; y++) disc(g, 0, 12, y < 7 || y > 20 ? 7.5 : 8.6 + Math.sin(((y - 7) / 13) * Math.PI) * 1.8, y, y, x => `slate:${x < -4 ? 1.75 : x > 4 ? 0.75 : 1.25}`); disc(g, 0, 12, 10, 23, 24, (_, y) => (y === 24 ? "slate:2.25" : "slate:1"));
    g.box(-5, 8, 20, 4, 17, 23, (x, y, z) => (x === -5 || x === 4 || y === 8 || y === 17 ? "bronze:2" : z < 23 ? (mod(x, 3) === 0 ? "slate:0.75" : "glow:1.5") : null)); disc(g, 0, 7, 2.7, 25, 40, (x, y) => (mod(y, 7) === 4 ? "bronze:1.75" : `slate:${x < 0 ? 1.75 : 1.25}`)); g.box(-3, 36, 0, 2, 41, 8, (_, y) => (y === 41 ? "slate:2" : "slate:1.25"));
    ball(g, 3, 28, 15, 3.6, "bronze:2.25"); return g.box(7, 28, 15, 8, 30, 15, "bronze:1.75").box(1, 33, 15, 4, 33, 15, "timber:1.5");
  },
  // 海図の机。望遠鏡と船の模型
  desk() {
    const g = new Grid(0, 0, 0, 22, 46, 40);
    g.box(0, 14, 0, 19, 16, 38, (x, y) => (y === 16 ? `deck:${mod(x, 6) === 5 ? 1.25 : 2.25}` : "timber:1.25")); for (const x of [1, 16]) g.box(x, 0, 1, x + 2, 13, 3, "timber:1.75"); g.box(0, 1, 26, 17, 13, 37, (_, y) => (y === 7 ? "sea:0.75" : "sea:1.75")); for (const y of [4, 10]) g.box(18, y, 30, 18, y, 33, "gold:2.25");
    g.box(3, 17, 3, 17, 17, 22, (x, _, z) => (x === 3 || x === 17 || z === 3 || z === 22 ? "hide:2.25" : Math.hypot(x - 7, (z - 8) * 0.8) < 3.4 || Math.hypot(x - 13, z - 17) < 2.6 ? "grass:2" : mod(x + z, 7) === 0 ? "red:2" : "cream:2.75"));
    for (const [x, z] of [[4, 6], [10, 4], [9, 13]]) line(g, [x, 18, z], [8, 25, 8], 1, "timber:1.5"); line(g, [3, 24, 4], [13, 31, 14], 3, t => (t > 0.85 || mod(Math.floor(t * 10), 4) === 0 ? "gold:2.5" : "bronze:1.75"));
    for (let z = 24; z < 38; z++) { const w = z < 27 ? 1 : z > 35 ? 1 : 2; g.box(9 - w, 19, z, 8 + w, 21 + (z < 26 || z > 35 ? 1 : 0), z, (_, y) => (y > 20 ? "timber:2.25" : "red:1.5")); } g.box(7, 17, 28, 10, 18, 33, "timber:0.75").box(8, 22, 31, 8, 37, 31, "timber:1.5"); for (let y = 24; y < 36; y++) g.box(9, y, 27 + ((y - 24) >> 2), 9, y, 35 - ((y - 24) >> 2), mod(y, 6) === 5 ? "rope:2" : "cream:3"); return g;
  },
  // 縄で吊った棚。称号の杯・巻き貝・浮き玉・ひとで
  shelf() {
    const g = new Grid(-1, -2, 0, 40, 26, 11);
    g.box(0, 0, 0, 38, 1, 9, (_, y) => (y ? "deck:2.25" : "deck:1")); for (const x of [2, 35]) line(g, [x, 2, 7], [x + 1, 24, 0], 1, "rope:2.25");
    g.box(6, 2, 2, 12, 3, 7, "timber:1").box(8, 4, 4, 10, 6, 5, "gold:1.5"); for (let y = 7; y < 14; y++) disc(g, 9.5, 4.5, 2 + (y - 7) * 0.45, y, y, x => `gold:${x < 9 ? 2.5 : 1.9}`); for (const x of [4, 14]) g.box(x, 8, 4, x, 12, 4, "gold:2").box(Math.min(x, x === 4 ? 5 : 13), 12, 4, x === 4 ? 5 : 14, 12, 4, "gold:2");
    ball(g, 20, 5, 5, 3.6, (x, y) => (mod(x + y, 3) === 0 ? "rose:1.75" : "rose:2.75")); g.box(23, 3, 4, 25, 4, 5, "cream:2.75"); return ball(g, 31, 6, 5, 4.4, (x, y, z) => (mod(x, 4) === 0 || mod(y, 4) === 0 ? "rope:2" : "green:2.25"));
  },
  // 壁に掛けた、交差した櫂
  wall() { const g = new Grid(-24, -16, 0, 24, 18, 5); for (const s of [-1, 1]) { line(g, [s * -20, -12, s > 0 ? 1 : 2], [s * 14, 9, s > 0 ? 1 : 2], 2, "timber:2.25"); for (let k = 0; k < 11; k++) g.box(s * (13 + Math.round(k * 0.85)) - 1, 7 + Math.round(k * 0.55), s > 0 ? 1 : 2, s * (13 + Math.round(k * 0.85)) + 1, 12 + Math.round(k * 0.55), s > 0 ? 2 : 3, k > 6 ? "red:2" : "sea:2"); } return g; },
  // 羅針盤の丸い敷物
  carpet() { const R = 27, g = new Grid(-R - 1, 0, -R - 1, R + 1, 0, R + 1), star = (a, b, k) => Math.abs(a) ** 0.6 + Math.abs(b) ** 0.6 < k ** 0.6; ring(g, -R, R, -R, R, (x, z) => { const a = x + 0.5, b = z + 0.5, d = Math.hypot(a, b); if (d < R) g.set(x, 0, z, d > R - 2 ? "rope:2" : d > R - 4 ? "cream:2.75" : star(a, b, 22) ? ((a * b > 0) === Math.abs(a) > Math.abs(b) ? "red:2.25" : "red:1.5") : star((a + b) * 0.707, (a - b) * 0.707, 17) ? "cream:2.75" : Math.abs(d - 15) < 0.8 ? "sea:2.5" : "navy:2"); }); return g; },
  // 旅の行李
  chest() { const g = new Grid(-17, 0, -11, 17, 22, 12); g.box(-15, 0, -9, 14, 11, 8, (x, y, z) => (mod(x + 15, 12) < 3 || y === 0 ? "bronze:1.75" : `navy:${mod(y, 4) === 0 ? 1.25 : 2}`)); for (let y = 0; y < 7; y++) { const s = Math.round(Math.sqrt(81 - y * y * 1.4)); g.box(-15, 12 + y, -s, 14, 12 + y, s - 1, x => (mod(x + 15, 12) < 3 ? "bronze:2" : y === 0 ? "navy:1" : "navy:2.25")); } g.box(-3, 8, 9, 2, 14, 10, "gold:2").box(-1, 10, 11, 0, 11, 11, "dark:0.5"); for (const x of [-17, 15]) g.box(x, 5, -4, x + 1, 7, 3, (_, y, z) => (y === 7 && z > -4 && z < 3 ? null : "rope:2")); return g; },
  // 釣り竿の樽
  rods() { const g = new Grid(-10, 0, -9, 12, 64, 9); disc(g, 0, 0, 6.4, 0, 14, (x, y, z) => (y === 3 || y === 11 ? iron : `timber:${mod(x + z, 4) ? 2 : 1.25}`)); [[-3, -2, -8, -4, "red"], [1, -3, 2, -7, "sea"], [3, 2, 10, -1, "gold"]].forEach(([x, z, X, Z, c], i) => { line(g, [x, 10, z], [X, 60 - i * 5, Z], 2, t => (t < 0.35 ? "timber:1.25" : mod(Math.floor(t * 14), 4) === 0 ? `${c}:2.25` : "hide:2.5")); g.box(x, 18, z + 1, x + 1, 20, z + 2, "gold:1.75"); }); return g.box(9, 28, 0, 10, 29, 1, "cream:3").box(9, 26, 0, 10, 27, 1, "red:2.25"); },
  loop() { const g = new Grid(-12, -12, 0, 12, 12, 5); ring(g, -11, 11, -11, 11, (x, y) => { const d = Math.hypot(x + 0.5, y + 0.5); if (d > 5.4 && d < 10.6) g.box(x, y, 0, x, y, d > 6.6 && d < 9.4 ? 3 : 2, Math.min(Math.abs(x + 0.5), Math.abs(y + 0.5)) < 3 ? "red:2" : "cream:3"); }); return g; },
};
const WOOD = {
  name: "個人の部屋（森の部屋）", chair: () => F.stool(), pet: ["dog", ["leather", "cream"]],
  owner: { species: "elf", outfit: "smith", hat: "none", hair: "braid", hairColor: "chestnut", skin: "tan", eye: "green" },
  // 丸太を積んだ壁。1 本ごとに、上を明るく、継ぎ目を暗くする
  skin: H => (u, y) => { const k = mod(y, 9), row = Math.floor(y / 9); return y > H - 5 ? "timber:0.75" : k === 0 ? "timber:0.25" : `timber:${q((k > 6 ? 2.1 : k > 3 ? 1.75 : 1.35) + (hash((u + row * 23) >> 5, row, 4) - 0.5) * 0.5)}`; },
  floor: (x, z) => `soil:${mod(x, 9) === 0 ? 0.25 : q(1.1 + (hash(Math.floor(x / 9), (z + Math.floor(x / 9) * 13) >> 5, 2) - 0.5) * 0.6)}`,
  hole: u => Array.from({ length: 26 }, (_, i) => [u - 13 + i, u - 13 + i, 28, Math.round(45 + Math.sqrt(169 - (i + 0.5 - 13) ** 2))]),
  // 木の窓。外は森
  view() {
    const g = new Grid(-20, 22, -8, 20, 64, 9), tree = (x, y, r, k) => ring(g, x - r, x + r, y - r, y + r, (a, b) => Math.hypot(a + 0.5 - x, b + 0.5 - y) < r && Math.abs(a) < 14 && g.set(a, b, k, `${k < -6 ? "grass" : "green"}:${q(1.4 + hash(a >> 1, b >> 1, k) * 1.1)}`));
    g.box(-13, 28, -7, 12, 33, -7, "grass:1.5"); tree(-9, 41, 7, -7); tree(8, 38, 7, -7); tree(1, 36, 5, -6); g.box(-10, 28, -6, -9, 36, -6, "timber:1").box(8, 28, -6, 9, 34, -6, "timber:1");
    ring(g, -17, 17, 25, 62, (x, y) => { const d = y > 45 ? Math.hypot(x + 0.5, y - 45.5) : Math.abs(x + 0.5); if (d >= 13 && d < 16.5 && y > 26) g.box(x, y, 1, x, y, 3, `timber:${d > 15 ? 1.5 : 2.5}`); }); g.box(-1, 28, -4, 0, 57, -3, "timber:2.25").box(-13, 42, -4, 12, 43, -3, "timber:2.25").box(-18, 25, 1, 17, 27, 8, (_, y) => (y === 27 ? "timber:2.75" : "timber:1.25"));
    for (const [x, h] of [[-12, 7], [1, 5], [10, 8]]) { g.box(x - 2, 28, 3, x + 2, 32, 7, (_, y) => (y === 32 ? "rose:1.75" : "rose:1.25")); ball(g, x, 32 + (h >> 1), 5, h / 2 + 0.6, leafy); } return g;
  },
  // 木の幹の寝台。枝と葉が、枕の上の屋根になる
  bed() {
    const g = new Grid(-20, 0, -1, 22, 70, 62);
    for (const [x, z, h] of [[-15, 3, 60], [15, 3, 60], [-15, 54, 40], [15, 54, 21]]) { disc(g, x, z, 3, 0, h, bark); if (h < 50) disc(g, x, z, 2.2, h, h + 1, "hide:2.25"); }
    g.box(-13, 5, 1, 12, 30, 3, (x, y) => (y > 30 - ((x + 0.5) / 5.5) ** 2 ? null : Math.abs(x + 0.5) + Math.abs(y - 23) < 4 ? "grass:2.25" : `timber:${mod(x, 6) === 0 ? 1.25 : 2}`)); for (const x of [-16, 14]) g.box(x, 5, 5, x + 2, 11, 52, (_, y) => (y === 11 ? "timber:2.5" : "timber:1.5")); g.box(-13, 5, 53, 12, 16, 55, (x, y) => (y > 16 - ((x + 0.5) / 8) ** 2 ? null : y > 13 ? "timber:2.5" : "timber:1.75"));
    const patch = ["green:1.75", "ochre:2.25", "red:1.75", "grass:2.25", "rose:2.25"]; g.box(-13, 4, 4, 13, 11, 52, "cream:2.25").box(-14, 10, 18, 13, 13, 52, (x, _, z) => (mod(x, 7) === 0 || mod(z, 7) === 4 ? "cream:2.5" : patch[Math.floor(hash(Math.floor(x / 7), Math.floor((z - 4) / 7), 6) * 5)]));
    g.box(-11, 12, 5, -1, 16, 13, "cream:3").box(1, 12, 6, 10, 15, 14, "grass:2.5"); line(g, [-15, 58, 3], [14, 60, 3], 2, "timber:1.25"); line(g, [-16, 57, 4], [-16, 39, 53], 2, "timber:1.25");
    for (let k = 0; k < 9; k++) ball(g, -15 + k * 4, 60 + mod(k * 5, 4), 5 + mod(k, 3), 5 + mod(k * 7, 5) * 0.55, leafy); for (let k = 0; k < 11; k++) ball(g, -16 + mod(k, 2), 58 - Math.round(k * 1.6), 8 + k * 4.6, 5.4 - k * 0.14 + mod(k * 5, 3) * 0.4, leafy); for (const [x, l] of [[-9, 9], [1, 13], [10, 7]]) for (let y = 0; y < l; y++) g.box(x + (mod(y, 4) < 2 ? 0 : 1), 57 - y, 7, x + 1 + (mod(y, 4) < 2 ? 0 : 1), 57 - y, 7, `grass:${mod(y, 3) ? 1.5 : 2.5}`); return g;
  },
  // 石の炉。棚板に、松かさと小さな鉢を並べる
  warm() {
    const g = new Grid(-21, 0, 0, 21, 48, 26);
    g.box(-18, 0, 0, 17, 33, 12, (x, y) => lime(x + 40, y, 9, 1.75).replace("lime", "stone")).cut(-9, 2, 3, 8, 19, 12, (x, y) => y < 11 || Math.hypot(x + 0.5, y - 10.5) < 8.7).box(-9, 2, 2, 8, 19, 2, "dark:0.75").box(-9, 2, 3, 8, 2, 12, "dark:1");
    g.box(-19, 0, 13, 18, 1, 22, x => `stone:${mod(x, 9) === 0 ? 0.75 : 2.1}`).box(-20, 34, 0, 19, 36, 15, (_, y) => (y === 36 ? "timber:2.5" : "timber:1.25")); line(g, [-6, 3, 7], [5, 3, 7], 2, "timber:1.5"); line(g, [-5, 3, 11], [5, 5, 7], 2, "timber:1.75");
    [2, 4, 5, 8, 9, 6, 7, 10, 6, 4, 2].forEach((h, i) => g.box(i - 6, 5, 8, i - 6, 5 + h, 9, (_, y) => (y > 5 + h * 0.55 ? "ochre:2.25" : "glow:1.75"))); F.candle(g, -16, 37, 6); for (const [x, m] of [[-8, "soil"], [13, "leather"]]) ball(g, x, 39, 8, 2.6, (a, y) => `${m}:${mod(a + y, 2) ? 1 : 2}`); return g.box(2, 37, 6, 7, 41, 10, (_, y) => (y === 41 ? "sage:2.5" : "sage:1.75"));
  },
  // 切り株の机。開いた本と、薬草の鉢
  desk() {
    const g = new Grid(0, 0, 0, 24, 40, 41);
    for (const z of [6, 32]) disc(g, 9, z, 7, 0, 12, (x, y, b) => (y === 12 ? "hide:2" : bark(x, y, b))); for (let z = 0; z < 39; z++) { const w = 18 + Math.floor(hash(z >> 2, 3) * 3); g.box(0, 13, z, w, 16, z, (x, y) => (x > w - 2 ? (y === 16 ? "timber:1.75" : bark(x, y, z)) : y === 16 ? `hide:${mod(x + (z >> 4), 5) === 0 ? 1.5 : 2.1}` : "timber:1")); }
    g.box(4, 17, 13, 15, 18, 25, (x, y, z) => (y === 17 ? "green:1.5" : z === 19 ? "cream:2" : mod(x, 3) === 1 && z !== 13 && z !== 25 ? "cream:2.25" : "cream:3")); for (const [x, z, h] of [[6, 5, 9], [13, 33, 7]]) { disc(g, x, z, 3, 17, 21, (_, y) => (y === 21 ? "rose:1.75" : "rose:1.25")); ball(g, x, 22 + (h >> 1), z, h / 2, leafy); } F.candle(g, 14, 17, 6); return g.box(4, 17, 30, 7, 23, 33, (_, y) => (y > 21 ? "hide:2" : "ochre:2.25"));
  },
  // 枝で支えた棚。称号の盾・本・きのこ
  shelf() {
    const g = new Grid(-1, -8, 0, 40, 26, 12); g.box(0, 0, 0, 38, 1, 9, (_, y) => (y ? "timber:2.75" : "timber:1")); for (const x of [5, 32]) line(g, [x, -7, 0], [x, -1, 7], 2, bark(1, 1, 1));
    ring(g, 2, 18, 2, 21, (x, y) => { const a = Math.abs(x - 9.5), low = y < 11 ? 7.5 * Math.sqrt(Math.max(0, 1 - ((11 - y) / 10) ** 2)) : 7.5; if (a < low) g.box(x, y, 1, x, y, a > low - 2 || y > 18 ? 3 : 2, a > low - 2 || y > 18 ? "gold:2" : a + Math.abs(y - 12) < 4 ? "cream:3" : x < 10 ? "green:2" : "green:1.5"); });
    [["red", 11], ["ochre", 9], ["sea", 12], ["leather", 10]].forEach(([c, h], i) => g.box(20 + i * 3, 2, 2, 22 + i * 3, h, 7, (x, y) => (y === h - 2 ? "gold:2" : `${c}:${x === 20 + i * 3 ? 1.25 : 1.9}`))); g.box(34, 2, 4, 35, 5, 5, "cream:2.75"); return disc(g, 35, 5, 3.4, 6, 8, (_, y) => (y === 8 ? "red:2.5" : "red:1.75"));
  },
  // 1 枚の大きな葉の敷物
  carpet() { const g = new Grid(-36, 0, -30, 36, 0, 30); ring(g, -36, 36, -30, 30, (x, z) => { const a = (x + 0.5) * 0.94 + (z + 0.5) * 0.34, b = (z + 0.5) * 0.94 - (x + 0.5) * 0.34, t = (a + 33) / 66, w = t > 0 && t < 1 ? 21 * Math.sin(Math.PI * t ** 0.8) ** 0.8 : 0; if (Math.abs(b) < w || (t <= 0.03 && t > -0.03 && Math.abs(b) < 1.4)) g.set(x, 0, z, Math.abs(b) > w - 1.6 ? "ochre:2.25" : Math.abs(b) < 1 || mod(a - Math.abs(b) * 0.8, 11) < 1.6 ? "grass:2.75" : b < 0 ? "green:2" : "green:1.6"); }); return g; },
  // 薪と、木の実のかご
  chest() {
    const g = new Grid(-19, 0, -12, 18, 24, 13), log = (cx, cy) => ring(g, -4, 4, -4, 4, (x, y) => { const p = Math.hypot(x + 0.5, y + 0.5); if (p < 4.2) g.box(cx + x, cy + y, -10, cx + x, cy + y, 9, (_, b, z) => (p > 3 ? `timber:${mod(z, 9) ? 1.4 : 0.9}` : `hide:${p > 1.6 ? 2.5 : 1.75}`)); });
    for (const [x, y] of [[-14, 4], [-6, 4], [2, 4], [-10, 11], [-2, 11], [-6, 18]]) log(x, y); for (let y = 0; y < 9; y++) disc(g, 11, 4, 5 + y * 0.15, y, y, (x, _, z) => (y > 6 && Math.hypot(x - 10.5, z - 3.5) < 4.6 ? null : `rope:${mod(x + z + y, 3) ? 2 : 1.25}`)); disc(g, 11, 4, 4.8, 6, 7, (x, _, z) => (hash(x >> 1, z >> 1) > 0.45 ? "red:2.25" : "ochre:2")); return g;
  },
  // 杖・釣り竿・たも網
  rods() { const g = new Grid(-12, 0, -9, 14, 64, 9); disc(g, 0, 0, 6.4, 0, 13, (x, y, z) => (y > 11 && Math.hypot(x + 0.5, z + 0.5) < 4.4 ? null : y === 13 ? "hide:2.25" : bark(x, y, z))); line(g, [-2, 8, -2], [-7, 58, -4], 2, t => (t < 0.3 ? "timber:1.5" : "hide:2.25")); line(g, [1, 8, 1], [2, 42, -2], 2, "timber:1.75"); line(g, [2, 42, -2], [6, 40, -2], 2, "timber:1.75"); line(g, [3, 8, 0], [8, 38, 0], 1, "timber:2.25"); ring(g, 3, 14, 38, 51, (x, y) => { const d = Math.hypot(x - 8.5, y - 44.5); if (d < 6) g.set(x, y, 0, d > 4.7 ? "timber:2.5" : mod(x + y, 2) ? "rope:2.5" : null); }); return g; },
  loop() { const g = new Grid(-12, -12, 0, 12, 12, 6); for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; ball(g, Math.cos(a) * 7.5, Math.round(Math.sin(a) * 7.5), 2.5, 2.8, leafy); if (k % 4 === 1) g.box(Math.round(Math.cos(a) * 7.5), Math.round(Math.sin(a) * 7.5), 5, Math.round(Math.cos(a) * 7.5) + 1, Math.round(Math.sin(a) * 7.5) + 1, 5, "red:2.25"); } return g; },
};
export function home({ theme = "sea" } = {}) {
  const W = 7, D = 7, H = 70, sea = theme === "sea", t = sea ? SEA : WOOD, r = base(W, D, t.name), Z = D * T, skin = t.skin(H), cap = sea ? "lime:2.75" : "timber:2"; r.h = H;
  floor(r.g, [[0, 1, W, D - 1]], t.floor);
  const n = wall(r, "N", 0, T, Z, skin, { h: H, cap, niches: t.hole(57) }), w = wall(r, "W", 0, Z, Z - T, skin, { h: H, cap }), e = wall(r, "E", Z, T, Z - T, skin, { h: H, cap, windows: [[44, 30, 22, 28]] });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(34, 40), new THREE.MeshBasicMaterial()); sky.position.set(57, 43, -8.2); sky.userData.time = l => sky.material.color.set(l.mid); n.add(sky);
  add(n, solidify(t.view()), 57, 0, 0); add(n, solidify(gyotaku(sea)), 95, 45, 1); add(w, solidify(t.shelf()), 26, 34, 1); if (t.wall) add(w, solidify(t.wall()), 98, 42, 1); lampOn(r, w, 74, 34); add(e, solidify(t.loop()), 84, 42, 1); lampOn(r, e, 108, 36);
  for (const [k, o] of [["bed", t.bed()], ["warm", t.warm()], ["mirror", mirror(sea)], ["hang", hanger(sea)], ["desk", t.desk()], ["rug", t.carpet()], ["nest", nest(sea)], ["chest", t.chest()], ["rods", t.rods()]]) put(r, o, ...SPOT[k], k === "chest" ? -0.12 : 0);
  put(r, t.chair(), 36, 117, -1.3); doorway(r, 3.8, D);
  // 住人は姿見の前に立つ。鏡の像は、同じ住人を平たくして貼る（いつもの視点に合わせた位置）
  const who = build(t.owner), image = new THREE.Mesh(bake(t.owner), new THREE.MeshLambertMaterial({ vertexColors: true })), pet = E.pet(...t.pet);
  put(r, who.root, 125, T + 23, Math.PI); add(r.g, image, 132, 13, T + 3.7); image.scale.set(-1, 1, 0.04); put(r, pet, SPOT.nest[0], SPOT.nest[1], 0.7, 1); r.ticks = [k => pose(who, "idle", k, 3), k => pet.tick(k, 0)];
  r.fire.push([r.g, SPOT.warm[0], 12, T + (sea ? 25 : 14)]); r.lights.push([88, 58, 112, 0.95], [SPOT.warm[0], 24, T + 32, 0.5, true], [30, 44, 118, 0.4]); r.people = []; return r;
}

export const rooms = ({ room }) => ({
  den: ["酒場の奥の部屋", () => room(den())],
  trial: ["工房の 3 段目の部屋（案）", () => room(trial())],
  veranda: ["屋内の喫煙所（案）", () => room(veranda())],
  homeSea: ["個人の部屋（海の部屋）", () => room(home({ theme: "sea" }))],
  homeWood: ["個人の部屋（森の部屋）", () => room(home({ theme: "wood" }))],
});
