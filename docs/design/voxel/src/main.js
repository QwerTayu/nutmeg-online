import * as THREE from "three";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { dock, sky } from "./stage.js";
import { SCENES } from "./scenes.js";
import { CAST } from "./outfits.js";

const $ = id => document.getElementById(id), canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), light = sky(scene), camera = new THREE.PerspectiveCamera(26, 1, 4, 3000);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PLACES = { dock: { make: dock, light: 95 }, ...SCENES }, built = {};
let place = PLACES.dock;
const st = { place: "dock", who: "all", outfit: "", motion: "idle", time: "day", cam: "near", turn: 0, freeze: null };
let actors = [], dragX = 0;

const spec = i => {
  const c = CAST[i];
  if (!st.outfit || place.still) return c;
  const o = CAST.find(d => d.outfit === st.outfit);
  return { ...c, outfit: st.outfit, hat: o.hat };
};
function cast() {
  for (const a of actors) { scene.remove(a.root); a.root.traverse(o => o.geometry?.dispose()); }
  const spots = place.spots;
  const ids = (st.who === "all" || place.still ? CAST.map((_, i) => i) : [CAST.findIndex(c => c.id === st.who)]).slice(0, spots?.length ?? 4);
  actors = ids.map((i, k) => {
    const a = build(spec(i));
    a.seed = i; a.x = ids.length > 1 ? (k - 1.5) * 25 : 0; a.z = ids.length > 1 ? [0, 3, 3, 0][k] : 2;
    a.face = ids.length > 1 ? [0.34, 0.12, -0.12, -0.34][k] : -0.42;
    if (spots) [a.x, a.z, a.face] = spots[k];
    a.root.traverse(o => (o.frustumCulled = false));
    scene.add(a.root); return a;
  });
}
function frame(now) {
  const t = st.freeze ?? (calm ? 0.8 : now / 1000);
  const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { renderer.setPixelRatio(r); renderer.setSize(w, h, false); }
  camera.aspect = w / h;
  const P = place, town = st.cam === "town" && !["parts", "stages", "shops"].includes(st.place), solo = actors.length === 1;
  for (const a of actors) {
    a.root.position.set(a.x, 0, a.z); a.root.rotation.y = a.face + (P.spin ? 0 : st.turn);
    const [rx, rz, mz] = P.loop ?? [42, 17, -2];
    if ((town || P.loop) && st.motion === "walk") {
      const p = t * 17.6 / rx + a.seed * 1.57;
      a.root.position.set(Math.cos(p) * rx, 0, Math.sin(p) * rz + mz);
      a.root.rotation.y = Math.atan2(-Math.sin(p) * rx, Math.cos(p) * rz);
    }
    pose(a, P.still ? "idle" : st.motion, t, a.seed); a.root.position.y = 0;
  }
  camera.fov = town ? 40 : P.fov ?? 26;
  const tan = Math.tan((camera.fov * Math.PI) / 360);
  const wide = town ? 0 : P.wide ?? (solo ? 34 : 104), tall = P.tall ?? (solo ? 50 : 54);
  // 町の距離: 1 マス（23）が 48 CSS px になる高さ
  const d = town ? (h / 48) * 23 / (2 * tan) : Math.max(tall / (2 * tan), wide / (2 * tan * camera.aspect));
  const el = town ? 0.62 : P.el ?? 0.3, ty = town ? 6 : P.ty ?? 18, turn = P.spin ? st.turn : 0;
  const sag = town ? 0 : st.pad ?? 0;
  camera.position.set(-Math.sin(turn) * Math.cos(el) * d, ty + Math.sin(el) * d, Math.cos(turn) * Math.cos(el) * d); camera.lookAt(0, ty - sag * d * tan * 2, 0);
  light.haze(d); camera.updateProjectionMatrix(); renderer.render(scene, camera);
}
const press = (g, v) => document.querySelectorAll(`[data-g=${g}]`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
// 場面は、はじめて開いたときに作る
function go() {
  for (const b of Object.values(built)) b.visible = false;
  place = PLACES[st.place]; built[st.place] ??= scene.add(place.make()).children.at(-1); built[st.place].visible = true;
  st.turn = 0; light.reach(place.light); light.set(st.time);
  for (const [id, on] of [["who", !place.spots || place.spots.length > 1], ["outfit", !place.spots || place.spots.length > 1], ["motion", !place.spots || place.spots.length > 1], ["cam", !["parts", "stages", "shops"].includes(st.place)]]) $(id).parentElement.hidden = !on;
}
function set(g, v) {
  st[g] = v; press(g, v);
  if (g === "place") { go(); cast(); }
  if (g === "time") light.set(v);
  if (g === "who" || g === "outfit") cast();
}
const row = (id, g, list) => ($(id).innerHTML = list.map(([v, l]) => `<button type="button" data-g="${g}" data-v="${v}">${l}</button>`).join(""));
row("place", "place", [["dock", "住人"], ["parts", "地面と小物"], ["stages", "鐘楼の段階"], ["shops", "工房の段"]]);
row("who", "who", [["all", "全員"], ...CAST.map(c => [c.id, c.label])]);
row("outfit", "outfit", [["", "各自の衣装"], ["deckhand", "荷役"], ["navigator", "航海士"], ["smith", "職人"], ["merchant", "商人"]]);
row("motion", "motion", [["idle", "待機"], ["walk", "歩行"], ["wave", "挨拶"]]);
row("cam", "cam", [["near", "接近"], ["town", "町の距離"]]);
row("time", "time", [["day", "昼"], ["dusk", "夕"]]);
document.addEventListener("click", e => { const b = e.target.closest("[data-g]"); if (b) set(b.dataset.g, b.dataset.v); });
// 広場は、丘の家の中へ視点が入らない範囲だけ回す
const spin = a => { const m = place.spinMax ?? Infinity; st.turn = Math.max(-m, Math.min(m, st.turn + a)); };
canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); dragX = e.clientX; });
canvas.addEventListener("pointermove", e => { if (e.buttons) { spin((e.clientX - dragX) * 0.011); dragX = e.clientX; } });
canvas.addEventListener("keydown", e => { if (e.key === "ArrowLeft") spin(-0.2); if (e.key === "ArrowRight") spin(0.2); });
for (const g of ["place", "who", "outfit", "motion", "cam", "time"]) set(g, st[g]);
$("wait").remove();
renderer.setAnimationLoop(frame);
window.sample = { st, set, frame, faces: () => actors.map(a => a.faces), town: () => { let n = 0; built[st.place].traverse(o => (n += o.faces ?? 0)); return n; }, info: () => renderer.info.render };
