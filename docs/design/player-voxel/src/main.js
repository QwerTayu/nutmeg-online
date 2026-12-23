import * as THREE from "three";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { stage } from "./stage.js";
import { CAST } from "./outfits.js";

const $ = id => document.getElementById(id), canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), light = stage(scene), camera = new THREE.PerspectiveCamera(26, 1, 1, 1500);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const st = { who: "all", outfit: "", motion: "idle", time: "day", cam: "near", turn: 0, freeze: null };
let actors = [], walkers = [];

const spec = i => {
  const c = CAST[i];
  if (!st.outfit) return c;
  const o = CAST.find(d => d.outfit === st.outfit);
  return { ...c, outfit: st.outfit, hat: o.hat };
};
function cast() {
  for (const a of actors) { scene.remove(a.root); a.root.traverse(o => o.geometry?.dispose()); }
  const ids = st.who === "all" ? CAST.map((_, i) => i) : [CAST.findIndex(c => c.id === st.who)];
  actors = ids.map((i, k) => {
    const a = build(spec(i));
    a.seed = i; a.x = ids.length > 1 ? (k - 1.5) * 25 : 0; a.z = ids.length > 1 ? [0, 3, 3, 0][k] : 2;
    a.face = ids.length > 1 ? [0.34, 0.12, -0.12, -0.34][k] : -0.42;
    a.root.traverse(o => (o.frustumCulled = false));
    scene.add(a.root); return a;
  });
}
function frame(now) {
  const t = st.freeze ?? (calm ? 0.8 : now / 1000);
  const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { renderer.setPixelRatio(r); renderer.setSize(w, h, false); }
  camera.aspect = w / h;
  const town = st.cam === "town", solo = actors.length === 1;
  for (const a of actors) {
    a.root.position.set(a.x, 0, a.z); a.root.rotation.y = a.face + st.turn;
    if (town && st.motion === "walk") {
      const p = t * 0.42 + a.seed * 1.57;
      a.root.position.set(Math.cos(p) * 42, 0, Math.sin(p) * 17 - 2);
      a.root.rotation.y = Math.atan2(-Math.sin(p) * 42, Math.cos(p) * 17);
    }
    pose(a, st.motion, t, a.seed); a.root.position.y = 0;
  }
  camera.fov = town ? 40 : 26;
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const wide = town ? 0 : solo ? 34 : 104, tall = solo ? 50 : 54;
  // 町の距離: 1 マス（16）が 48 CSS px になる高さ
  const d = town ? (h / 48) * 16 / (2 * tan) : Math.max(tall / (2 * tan), wide / (2 * tan * camera.aspect));
  const el = town ? 0.62 : 0.3, ty = town ? 6 : solo ? 18 : 18;
  const sag = town ? 0 : st.pad ?? 0;
  camera.position.set(0, ty + Math.sin(el) * d, Math.cos(el) * d); camera.lookAt(0, ty - sag * d * tan * 2, 0);
  light.haze(d); camera.updateProjectionMatrix(); renderer.render(scene, camera);
}
const press = (g, v) => document.querySelectorAll(`[data-g=${g}]`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
function set(g, v) {
  st[g] = v; press(g, v);
  if (g === "time") light.set(v);
  if (g === "who" || g === "outfit") cast();
}
const row = (id, g, list) => ($(id).innerHTML = list.map(([v, l]) => `<button type="button" data-g="${g}" data-v="${v}">${l}</button>`).join(""));
row("who", "who", [["all", "全員"], ...CAST.map(c => [c.id, c.label])]);
row("outfit", "outfit", [["", "各自の衣装"], ["deckhand", "荷役"], ["navigator", "航海士"], ["smith", "職人"], ["merchant", "商人"]]);
row("motion", "motion", [["idle", "待機"], ["walk", "歩行"], ["wave", "挨拶"]]);
row("cam", "cam", [["near", "接近"], ["town", "町の距離"]]);
row("time", "time", [["day", "昼"], ["dusk", "夕"]]);
document.addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (b) set(b.dataset.g, b.dataset.v); });
canvas.addEventListener("pointerdown", e => canvas.setPointerCapture(e.pointerId));
canvas.addEventListener("pointermove", e => { if (e.buttons) st.turn += e.movementX * 0.011; });
canvas.addEventListener("keydown", e => { if (e.key === "ArrowLeft") st.turn -= 0.2; if (e.key === "ArrowRight") st.turn += 0.2; });
for (const g of ["who", "outfit", "motion", "cam", "time"]) set(g, st[g]);
$("wait").remove();
renderer.setAnimationLoop(frame);
window.sample = { st, set, frame, faces: () => actors.map(a => a.faces) };
