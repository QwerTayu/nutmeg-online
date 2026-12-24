// 建物の中と、町の追加物の見本の画面。視点は町と同じ低い角度で、左右に回す。見る側に背を向けた壁は隠す。
import * as THREE from "three";
import { solidify, hash } from "./grid.js";
import { air, halos } from "./air.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { CAST } from "./outfits.js";
import { TIMES } from "./palette.js";
import { ground } from "./ground.js";
import { lamp, belfry } from "./pieces.js";
import * as B from "./buildings.js";
import * as R from "./rooms.js";
import * as E from "./extras.js";
import { amphitheater } from "./amphitheater.js";

const $ = id => document.getElementById(id), canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), sky = air(scene), camera = new THREE.PerspectiveCamera(42, 1, 6, 9000), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const put = (to, o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; to.add(o); return o; };

// 部屋を、真ん中が原点になるように置き、灯りを足す
function room(r) {
  const out = new THREE.Group(), body = put(new THREE.Group(), r.g, -r.w / 2, 0, -r.d / 2); out.add(body); r.g.updateMatrixWorld(true);
  for (const [x, y, z, power, always, reach = 330] of r.lights) { const p = new THREE.PointLight("#ffb45e", 0, reach, 1.1); p.position.set(x, y, z); p.userData.time = l => { p.intensity = power * (always ? 30 + l.lamp * 90 : 12 + l.lamp * 150); }; r.g.add(p); }
  // にじみは、壁の灯りなら壁に付ける。壁を隠すと一緒に消える
  const by = new Map(); for (const [o, ...p] of r.fire) by.set(o, [...(by.get(o) ?? []), p]);
  for (const [o, pts] of by) o.add(halos(pts, { size: 34, pool: 30, floor: 0.4 }));
  return Object.assign(out, { walls: r.walls, people: r.people.map(([x, y, a]) => [x * 23 - r.w / 2, y * 23 - r.d / 2, a]), w: r.w, h: r.h ?? 62, fit: r.fit?.map(([x, z]) => [x - r.w / 2, z - r.d / 2]), wide: r.w + 50, deep: r.d, tall: r.d * 0.62 + 75, ty: 16, el: 0.62, fov: 30, ticks: r.ticks, smoke: r.smoke });
}
function yard(rows, fill, o) {
  const g = new THREE.Group(), w = rows[0].length * 23, d = rows.length * 23; put(g, solidify(ground(rows)), -w / 2, 0, -d / 2); g.ticks = []; g.lamps = []; fill(g);
  if (g.lamps.length) g.add(halos(g.lamps)); return Object.assign(g, { walls: [], people: [], wide: w * 0.9, tall: 170, ty: 34, el: 0.34, fov: 30 }, o);
}
const post = (g, x, z) => { put(g, solidify(lamp()), x, 0, z); g.lamps.push([x, 47, z, 0]); };
const rows = (c, w, h) => Array(h).fill(c.repeat(w));
// next.html（これから建つ物）では、next.js の一覧に差し替える
const NEXT = document.body.dataset.page === "next" && (await import("./next.js")).places({ room, yard, post, rows, put });
const PLACES = NEXT ? { ...NEXT.rooms, ...NEXT.yards } : {
  office: ["港の案内所", () => room(R.office())],
  tavern: ["酒場", () => room(R.tavern())],
  shop1: ["工房（店 1 段）", () => room(R.workshop({ stage: 1, members: 3, color: "sea" }))],
  shop2: ["工房（店 2 段から）", () => room(R.workshop({ stage: 2, members: 6, color: "red" }))],
  shop14: ["工房（14 人）", () => room(R.workshop({ stage: 3, members: 14, color: "plum" }))],
  shed: ["作業小屋", () => room(R.workshop({ kind: "TM", stage: 1, members: 5, color: "green" }))],
  arena: ["円形闘技場", () => room(amphitheater())],
  arenaFair: ["闘技場（発表会）", () => room(amphitheater({ fair: true }))],
  rising: ["建つ途中", () => yard(rows("p", 26, 9), g => {
    put(g, solidify(E.rising(B.house({ w: 56, d: 46, floors: 3, mat: "rose", shut: "sage", seed: 3, roof: "hip" }), 0.22)), -210, 0, -20);
    put(g, solidify(E.rising(B.library(), 0.45)), -45, 0, -30); put(g, solidify(E.rising(B.lighthouse(), 0.6)), 165, 0, -30);
    put(g, solidify(E.materials()), -130, 0, 62, 0.1); put(g, solidify(E.materials()), 75, 0, 70, -0.15);
  }, { wide: 560, tall: 250, ty: 62, people: [[-168, 52, 2.8], [100, 58, -0.4]] })],
  plots: ["区画と札", () => yard([...rows("g", 14, 5), ...rows("p", 14, 2)], g => {
    put(g, E.plot(4, 3, ["工房", "建設予定地"]), -92, 0, -24);
    put(g, solidify(B.workshop({ kind: "shop", level: 1, mat: "ochre", roof: "slate", seed: 5 })), 72, 0, -22); put(g, E.closed(), 48, 14, 11);
    const s = E.label(["見本の工房"], 50, 14, { bg: "#5c3e31", ink: "#f6f0e2", size: 84 }); put(g, s, 72, 61.5, 2.1);
  }, { wide: 330, tall: 150, ty: 36, people: [[-60, 40, 3.5], [104, 58, -2.8]] })],
  smoke: ["喫煙所", () => yard(rows("g", 9, 8).map((r, y) => (y > 1 && y < 7 ? "ggpppppgg" : r)), g => { const s = g.smoke = put(g, E.smoking(), 0, 0, 0); g.ticks.push(s.tick); post(g, 74, -40); }, { wide: 190, tall: 135, ty: 28, el: 0.42, people: [[-7, 14, 3.0], [-38, -6, 1.4], [36, -8, -1.2], [14, 16, 3.6]] })],
  screen: ["祭りの帆幕", () => yard(rows("p", 11, 8), g => { put(g, E.screen(), 0, 0, -30); post(g, -98, 20); post(g, 98, 20); }, { wide: 240, tall: 165, ty: 54, el: 0.22, people: [[-30, 34, 3.0], [-6, 42, 3.2], [28, 36, 3.4], [52, 48, 3.7]] })],
  stele: ["石碑", () => yard(["ggggggggg", ...rows("p", 9, 5)], g => { put(g, E.stele(), 0, 0, -16); post(g, -84, 6); post(g, 84, 6); }, { wide: 200, tall: 135, ty: 42, el: 0.25, people: [[-30, 34, 2.9], [34, 38, 3.4]] })],
  pets: ["猫と犬", () => yard(rows("p", 5, 4), g => {
    [["cat", ["hide", "cream"], -34, 14, 0.5], ["cat", ["dark", "cream"], -12, -6, -0.2], ["dog", ["leather", "cream"], 14, 12, -0.4], ["dog", ["cream", "rope"], 38, -2, -0.8]].forEach(([k, c, x, z, a], i) => { const p = put(g, E.pet(k, c), x, 0, z, a); g.ticks.push(t => p.tick(t + i * 1.7, i === 2)); });
  }, { wide: 118, tall: 66, ty: 15, el: 0.3, people: [[-46, -22, 0.4]] })],
};
const INS = NEXT ? Object.keys(NEXT.rooms) : ["office", "tavern", "shop1", "shop2", "shop14", "shed", "arena", "arenaFair"];
const start = location.hash.slice(1), st = { view: PLACES[start] ? start : INS[1], time: "dusk", crowd: "2", turn: 0, freeze: null }, made = {}, focus = new THREE.Vector3();
let P, dragX = 0; const actors = CAST.map(c => build(c)); actors.forEach(a => { a.root.traverse(o => (o.frustumCulled = false)); scene.add(a.root); });

function frame(now) {
  const t = st.freeze ?? (calm ? 2 : now / 1000), w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { renderer.setPixelRatio(r); renderer.setSize(w, h, false); }
  camera.fov = P.fov; camera.aspect = w / h; const tan = Math.tan((P.fov * Math.PI) / 360), a = st.turn;
  const wide = P.deep ? Math.abs(Math.cos(a)) * P.wide + Math.abs(Math.sin(a)) * P.deep : P.wide, d = Math.max(P.tall / 2 / tan, wide / 2 / (tan * camera.aspect)) + (P.deep ?? 0) * 0.22;
  const eye = d => { camera.position.set(-Math.sin(a) * Math.cos(P.el) * d, Math.sin(P.el) * d, Math.cos(a) * Math.cos(P.el) * d).add(focus); camera.lookAt(focus); camera.updateMatrixWorld(); };
  focus.set(0, P.ty, 0); eye(d); if (P.deep) fit(eye, d, tan); sky.dome.position.copy(camera.position); camera.updateProjectionMatrix();
  for (const { o, n } of P.walls) o.visible = -Math.sin(a) * n[0] + Math.cos(a) * n[1] > -0.12;
  P.ticks?.forEach(f => f(t)); actors.forEach((o, i) => pose(o, i === 1 && Math.floor(t / 3) % 3 === 0 ? "wave" : "idle", t, i));
  renderer.render(scene, camera);
}
// 部屋の箱の 8 つの角が、ちょうど画面に収まる距離と中心を探す。丸い部屋は、角の代わりに P.fit の点（床の上の [x, z]）を使う
const corner = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
function fit(eye, d, tan) {
  camera.updateProjectionMatrix();
  const feet = P.fit ?? [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => [(x * P.w) / 2, (z * P.deep) / 2]);
  for (let k = 0; k < 6; k++) {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const [x, z] of feet) for (const y of [-4, P.h + 4]) { corner.set(x, y, z).project(camera); x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y); }
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    focus.addScaledVector(right, ((x0 + x1) / 2) * tan * camera.aspect * d).addScaledVector(up, ((y0 + y1) / 2) * tan * d);
    d *= Math.max(x1 - x0, y1 - y0) / 1.86; eye(d);
  }
}
function crowd() { const n = Number(st.crowd); if (P.smoke) { P.smoke.crowd = n; actors.forEach((a, i) => (a.root.visible = i < n)); } }
function look() {
  for (const o of Object.values(made)) o.visible = false;
  P = made[st.view] ??= scene.add(PLACES[st.view][1]()).children.at(-1); P.visible = true; st.turn = P.deep ? -0.35 : 0;
  sky.focus(focus.set(0, 0, 0), Math.max(P.wide, P.deep ?? 0) * 0.75);
  actors.forEach((a, i) => { const p = P.people[i]; a.root.visible = !!p; if (p) { a.root.position.set(p[0], 0, p[1]); a.root.rotation.y = p[2]; } });
  $("crowdBox").hidden = !P.smoke; crowd(); light();
}
// 模型なので、距離の霞はかけない
function light() { R.setGlass(TIMES[st.time].mid); sky.set(st.time); scene.fog.near = 1e5; scene.fog.far = 2e5; }
const press = (g, v) => document.querySelectorAll(`[data-g=${g}]`).forEach(b => { const on = b.dataset.v === v; b.setAttribute("aria-pressed", String(on)); if (on) b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.offsetLeft - 60; });
function set(g, v) { st[g] = v; press(g, v); if (g === "view") look(); if (g === "crowd") crowd(); if (g === "time") light(); }
const row = (id, g, list) => ($(id).innerHTML = list.map(([v, l]) => `<button type="button" data-g="${g}" data-v="${v}">${l}</button>`).join(""));
const names = ks => ks.map(k => [k, PLACES[k][0]]);
row("places", "view", names(INS)); row("outs", "view", names(Object.keys(PLACES).filter(k => !INS.includes(k)))); row("times", "time", [["morning", "朝"], ["day", "昼"], ["dusk", "夕"], ["night", "夜"]]); row("crowd", "crowd", [["0", "0 人"], ["1", "1 人"], ["2", "2 人"], ["4", "4 人"]]);
document.addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (b) set(b.dataset.g, b.dataset.v); });
canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); dragX = e.clientX; });
canvas.addEventListener("pointermove", e => { if (e.buttons) { st.turn += (e.clientX - dragX) * 0.008; dragX = e.clientX; } });
canvas.addEventListener("keydown", e => { if (e.key === "ArrowLeft") st.turn -= 0.2; if (e.key === "ArrowRight") st.turn += 0.2; });
requestAnimationFrame(() => setTimeout(() => {
  const t0 = performance.now(); set("view", st.view); set("crowd", st.crowd); set("time", st.time); $("wait").remove(); renderer.setAnimationLoop(frame);
  window.sample = { st, set, PLACES, made, camera, ms: Math.round(performance.now() - t0), info: () => renderer.info.render };
}));
