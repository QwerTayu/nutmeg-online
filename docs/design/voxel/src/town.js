// 町の見本の画面。視点は、低い角度・強めの遠近で固定し、左右にだけ回す（ADR.md の 2026-12-20 の行）。
import * as THREE from "three";
import { world, floor, X } from "./world.js";
import { air } from "./air.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { CAST } from "./outfits.js";
import { decode, encode, spec } from "./look.js";
import { SEASONS } from "./seasons.js";

const $ = id => document.getElementById(id), canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), sky = air(scene), camera = new THREE.PerspectiveCamera(42, 1, 6, 9000), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
// 見る場所: 名前、中心のマス、中心の高さ、縦と横に収める広さ、見下ろす角度、向き、人の立つマスと向き
const VIEWS = {
  all: ["全景", 24, 27, 10, 760, 1080, 0.5, -0.32, []],
  plaza: ["広場", 23.2, 21.4, 34, 235, 330, 0.36, 0, [[21.8, 23.6, 0.4], [22.7, 24.5, 0.2], [25.4, 24.4, -0.3], [26.4, 23.3, -0.5]]],
  dock: ["船着場", 13.4, 35.4, 34, 235, 330, 0.33, 0.45, [[13.4, 36.9, 0.6], [14.4, 37.4, 0.3], [16.2, 37, -0.4], [17, 37.5, -0.7]]],
  market: ["市場", 29, 42.4, 30, 200, 300, 0.36, 0.3, [[26.5, 43.4, 0.4], [27.4, 43.5, 0.1], [30.4, 43.4, -0.3], [31.6, 43.5, 2.6]]],
  tavern: ["酒場", 10.4, 26, 36, 200, 250, 0.3, -0.55, [[9.3, 27.2, 0.6], [10.2, 27.8, 0.1], [11.6, 27.2, -0.6], [7.4, 27.4, 0.5]]],
  guild: ["工房通り", 44, 27, 34, 230, 330, 0.36, 0.06, [[43.4, 29.2, 0.5], [44.4, 28.4, -0.5], [43.6, 26.4, 0.9], [44.5, 25.4, 0.1]]],
  hill: ["丘", 33.6, 11, 84, 250, 400, 0.2, -0.12, [[29.6, 11.6, 0.4], [33.4, 11.7, 0.2], [34.4, 11.5, -0.4], [38.2, 11.6, -0.3]]],
  cape: ["岬", 42.6, 45, 84, 300, 330, 0.12, 0.55, [[40.6, 44.6, 0.2], [41.4, 45.3, -0.3], [40.5, 43.4, 0.6], [39.4, 44, 0.9]]],
};
// 住人を作る画面から来たときは、その住人が 1 人で船着場に立つ
const code = location.hash.match(/look=(\w+)/)?.[1], me = code && spec(decode(code));
if (me) { $("make").textContent = "姿を直す"; $("make").href = "create.html#look=" + encode(decode(code)); }
const st = { view: me ? "dock" : "plaza", time: "day", season: "summer", turn: 0, freeze: null }, focus = new THREE.Vector3();
let town, actors = [], dragX = 0, V;
const fades = new Map();
const faded = m => { if (!fades.has(m)) { const c = m.clone(); c.transparent = true; c.opacity = 0.16; c.depthWrite = false; fades.set(m, c); } return fades.get(m); };
const ray = new THREE.Ray(), hit = new THREE.Vector3(), to = new THREE.Vector3();
// 人を隠す建物は半透明にする
function reveal() {
  let moved = false;
  for (const s of town.solid) {
    const hide = st.view !== "all" && actors.some(a => { to.set(a.root.position.x, a.root.position.y + 20, a.root.position.z); ray.origin.copy(camera.position); ray.direction.copy(to).sub(camera.position); const d = ray.direction.length(); ray.direction.divideScalar(d); const h = ray.intersectBox(s.box, hit); return h && h.distanceTo(camera.position) < d - 14; });
    if (hide === !!s.off) continue; s.off = hide; moved = true;
    s.o.traverse(o => { if (!o.isMesh) return; o.userData.own ??= o.material; o.material = hide ? faded(o.userData.own) : o.userData.own; });
  }
  if (moved) town.veil(faded);
}
function frame(now) {
  const t = st.freeze ?? (calm ? 2 : now / 1000), w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { renderer.setPixelRatio(r); renderer.setSize(w, h, false); }
  const [, , , , tall, wide, el, yaw] = V, tan = Math.tan((camera.fov * Math.PI) / 360); camera.aspect = w / h;
  const d = Math.max(tall / 2 / tan, ((st.view === "all" ? wide * 0.7 : Math.min(wide, tall * 0.9)) / 2) / (tan * camera.aspect)), a = yaw + st.turn;
  camera.position.set(focus.x - Math.sin(a) * Math.cos(el) * d, focus.y + Math.sin(el) * d, focus.z + Math.cos(a) * Math.cos(el) * d); camera.lookAt(focus); sky.dome.position.copy(camera.position); camera.updateProjectionMatrix();
  town.tick(t); actors.forEach((o, i) => { const y = o.root.position.y; pose(o, i === 1 && Math.floor(t / 3) % 3 === 0 ? "wave" : "idle", t, i); o.root.position.y = y; });
  reveal(); renderer.render(scene, camera);
}
function look() {
  V = VIEWS[st.view]; st.turn = 0; focus.set(X(V[1]), V[3], X(V[2])); sky.focus(focus, Math.max(V[4], V[5]) * (st.view === "all" ? 0.72 : 0.95));
  actors.forEach((a, i) => { const p = V[8][i]; a.root.visible = !!p; if (p) { const x = X(p[0]), z = X(p[1]); a.root.position.set(x, floor(x, z), z); a.root.rotation.y = p[2]; } });
}
const press = (g, v) => document.querySelectorAll(`[data-g=${g}]`).forEach(b => { const on = b.dataset.v === v; b.setAttribute("aria-pressed", String(on)); if (on) b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.offsetLeft - 60; });
function set(g, v) { st[g] = v; press(g, v); if (g === "view") look(); if (g === "time") sky.set(v); if (g === "season") { town.season(v); town.veil(faded); } }
const row = (id, g, list) => ($(id).innerHTML = list.map(([v, l]) => `<button type="button" data-g="${g}" data-v="${v}">${l}</button>`).join(""));
row("places", "view", Object.entries(VIEWS).map(([k, v]) => [k, v[0]])); row("times", "time", [["morning", "朝"], ["day", "昼"], ["dusk", "夕"], ["night", "夜"]]); row("seasons", "season", Object.entries(SEASONS).map(([k, v]) => [k, v.name]));
document.addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (!b) return;
  // 季節の絵は、はじめての 1 回だけ作るのに時間がかかる。押した印を先に描いてから替える
  if (b.dataset.g === "season") { press("season", b.dataset.v); requestAnimationFrame(() => setTimeout(() => set("season", b.dataset.v))); } else set(b.dataset.g, b.dataset.v);
});
canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); dragX = e.clientX; });
canvas.addEventListener("pointermove", e => { if (e.buttons) { st.turn += (e.clientX - dragX) * 0.008; dragX = e.clientX; } });
canvas.addEventListener("keydown", e => { if (e.key === "ArrowLeft") st.turn -= 0.2; if (e.key === "ArrowRight") st.turn += 0.2; });
// 「読み込み中」を先に描いてから組み立てる
addEventListener("hashchange", () => location.reload());
requestAnimationFrame(() => setTimeout(() => {
  const t0 = performance.now(); town = world(); scene.add(town); actors = (me ? [CAST[0], me, ...CAST.slice(2)] : CAST).map(c => build(c)); actors.forEach(a => { a.root.traverse(o => (o.frustumCulled = false)); scene.add(a.root); });
  set("view", st.view); set("time", st.time); press("season", st.season); $("wait").remove(); renderer.setAnimationLoop(frame);
  window.sample = { town, st, set, ms: Math.round(performance.now() - t0), info: () => renderer.info.render, VIEWS, camera, focus };
}));
