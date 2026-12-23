// 住人を作る画面。港へ着く船の甲板で、自分の見た目を選ぶ（WORLD_CONCEPT.md の「はじめての人は船で着く」）。
// 選んだ結果は 11 文字の文字列（look.js）。この見本では、町のページへ URL で渡すだけで、どこにも保存しない。
import * as THREE from "three";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { air } from "./air.js";
import { deckScene } from "./deck.js";
import { LOOK, START, encode, decode, spec, random } from "./look.js";
import { RAMPS, SKINS, HAIRS } from "./palette.js";

const $ = id => document.getElementById(id), canvas = $("view"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TABS = {
  species: ["種族", '<path d="M5 11 4 3l6 4h4l6-4-1 8a7 7 0 0 1-14 0Z"/><path d="M9.500 12v.5M14.500 12v.5"/>', "body"],
  face: ["顔", '<circle cx="12" cy="12" r="9"/><path d="M8.500 10v.5M15.500 10v.5M8.500 15c2 2 5 2 7 0"/>', "head"],
  hair: ["髪", '<path d="M4 20c0-3-1-5-1-9a9 9 0 0 1 18 0c0 4-1 6-1 9M7 14c0-3 1-4 3-5 2 1.500 5 2 7 1.500V14"/>', "head"],
  outfit: ["衣装", '<path d="m8 3-5 3 1.500 5L7 10v11h10V10l2.500 1L21 6l-5-3a4 4 0 0 1-8 0Z"/>', "body"],
  hat: ["帽子", '<path d="M2 17c3 2.500 17 2.500 20 0-1.500-1.500-3-2-4.500-2C17 9 15 6 12 6s-5 3-5.500 9c-1.500 0-3 .5-4.500 2Z"/><path d="M6.500 14c3 1.300 8 1.300 11 0"/>', "head"],
};
const swatch = { skin: SKINS, hairColor: HAIRS, eye: RAMPS, dye: RAMPS };
const GROUPS = { species: [["species", "種族"], ["ear", "耳と尻尾"]], face: [["skin", "肌"], ["eyes", "目"], ["eye", "瞳の色"], ["beard", "ひげ"]], hair: [["hairColor", "髪の色"], ["hair", "髪型"]], outfit: [["dye", "布の色"], ["outfit", "衣装"]], hat: [["hat", "かぶり物"]] };

let look = decode(location.hash.match(/look=(\w+)/)?.[1]), tab = "species", past = [], me, turn = 0.35, spin = 0, waveAt = -9, hop = -9, clock = 0, leaving = false;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), sky = air(scene), camera = new THREE.PerspectiveCamera(30, 1, 4, 9000), deck = deckScene(); scene.add(deck);
sky.set("morning"); sky.hemi.intensity = 2; sky.focus(new THREE.Vector3(0, 20, 0), 110);
const drop = a => a.root.traverse(o => o.geometry?.dispose());
function dress() { if (me) { scene.remove(me.root); drop(me); } me = build(spec(look)); me.root.traverse(o => (o.frustumCulled = false)); scene.add(me.root); }

// 選択肢の絵。本人の今の姿に、その選択肢だけを当てはめて描く
const small = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); small.setSize(176, 176, false);
const booth = new THREE.Scene(), eye = new THREE.PerspectiveCamera(24, 1, 4, 400); booth.add(new THREE.HemisphereLight("#dfeaff", "#8a6a5c", 2)); const bulb = new THREE.DirectionalLight("#ffe9c4", 2.7); bulb.position.set(-60, 80, 90); booth.add(bulb);
let queue = [];
function shoot({ c, s, near, k }) {
  const a = build(spec(s)); pose(a, "idle", 0.8, 0); a.root.rotation.y = k === "hair" ? 0.62 : -0.4; booth.add(a.root);
  const face = ["hair", "eyes", "beard"].includes(k), y = face ? 26.5 : near ? 30 : 18.5, d = face ? 50 : near ? 60 : 104; eye.position.set(0, y + d * 0.16, d); eye.lookAt(0, y, 0); small.render(booth, eye);
  c.getContext("2d").clearRect(0, 0, 176, 176); c.getContext("2d").drawImage(small.domElement, 0, 0); booth.remove(a.root); drop(a);
}
function panel(keep) {
  const body = $("body"), top = keep ? body.scrollTop : 0, held = document.activeElement?.dataset?.k && [document.activeElement.dataset.k, document.activeElement.dataset.v];
  document.querySelectorAll("#tabs button").forEach(b => { const on = b.dataset.tab === tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  const list = GROUPS[tab].filter(([k]) => k !== "ear" || look.species === "beast");
  if (!keep || body.dataset.list !== list.join()) {
    body.dataset.list = list.join();
    body.innerHTML = list.map(([k, name]) => `<section><h2 id="h-${k}">${name}</h2><div class="${swatch[k] ? "dots" : "pics"}" role="radiogroup" aria-labelledby="h-${k}">${LOOK[k].map(([v, l]) => `<button type="button" role="radio" data-k="${k}" data-v="${v}"${swatch[k] ? ` aria-label="${l}" title="${l}"><i>${[2, 3, 1, 2].map(n => `<b style="background:${swatch[k][v][n]}"></b>`).join("")}</i>` : `><canvas width="176" height="176" aria-hidden="true"></canvas>${l}`}</button>`).join("")}</div></section>`).join("");
  }
  body.scrollTop = top; queue = [];
  body.querySelectorAll("[data-k]").forEach(b => {
    const { k, v } = b.dataset, on = look[k] === v; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1;
    const c = b.querySelector("canvas"); if (!c) return;
    const s = { ...look, [k]: v }; if (k === "ear") s.species = "beast"; if (["hair", "eyes", "beard"].includes(k)) s.hat = "none"; 
    const near = !["outfit"].includes(k), key = encode(s) + near; if (c.dataset.key !== key) queue.push({ c, s, near, key, k });
  });
  if (held) body.querySelector(`[data-k="${held[0]}"][data-v="${held[1]}"]`)?.focus({ preventScroll: true });
}
function choose(next, note = true) {
  if (encode(next) === encode(look)) return;
  if (note) { past.push(look); if (past.length > 50) past.shift(); }
  look = next; $("undo").disabled = !past.length; hop = clock; dress(); panel(true); history.replaceState(null, "", "#look=" + encode(look));
}
$("tabs").innerHTML = Object.entries(TABS).map(([k, [l, d]]) => `<button type="button" role="tab" data-tab="${k}">${icon(d)}${l}</button>`).join("");
$("tabs").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; panel(); } });
$("body").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (b) choose({ ...look, [b.dataset.k]: b.dataset.v }); });
// 矢印キーで隣の選択肢・隣の見出しへ
document.addEventListener("keydown", e => {
  const n = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], a = document.activeElement; if (!n) return;
  if (a === canvas) { turn += n * 0.25; return; }
  if (!a?.dataset?.tab && !a?.dataset?.k) return;
  const l = [...a.parentElement.children], b = l[(l.indexOf(a) + n + l.length) % l.length]; e.preventDefault(); b.focus(); b.click();
});
$("undo").onclick = () => { const p = past.pop(); if (p) choose(p, false); $("undo").disabled = !past.length; };
$("wave").onclick = () => { waveAt = clock; turn = 0; };
$("dice").onclick = () => choose(random(Math.random));
$("go").onclick = () => { if (leaving) return; leaving = true; waveAt = clock; turn = 0; setTimeout(() => $("fade").classList.add("on"), calm ? 0 : 900); setTimeout(() => { location.href = "index.html#look=" + encode(look); }, calm ? 50 : 1450); };
// 町から戻ったときに、白い幕を残さない
addEventListener("pageshow", () => { leaving = false; $("fade").classList.remove("on"); });
let dragX = 0;
canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); dragX = e.clientX; spin = 0; });
canvas.addEventListener("pointermove", e => { if (!e.buttons) return; spin = (e.clientX - dragX) * 0.012; turn += spin; dragX = e.clientX; });

const cam = { y: 18, tall: 52 }, tip = new THREE.Vector3(), st = { freeze: null };
function frame(now) {
  clock = st.freeze ?? now / 1000; const t = calm ? 0.8 : clock, w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { renderer.setPixelRatio(r); renderer.setSize(w, h, false); }
  // 欄に隠れない四角を求め、その中へ人を収める
  const p = $("panel").getBoundingClientRect(), wide = p.left > w * 0.3, W = wide ? p.left : w, H = wide ? h : p.top, near = TABS[tab][2] === "head";
  const goal = near ? { y: 29, tall: 33 } : { y: 18.5, tall: 47 }, k = calm || st.freeze !== null ? 1 : 0.12; cam.y += (goal.y - cam.y) * k; cam.tall += (goal.tall - cam.tall) * k;
  const pad = 1.32, tan = Math.tan((camera.fov * Math.PI) / 360), d = Math.max((cam.tall * pad) / 2 / tan, (cam.tall * 0.72) / 2 / (tan * (W / H)));
  camera.aspect = W / H; camera.position.set(0, cam.y + d * 0.1, d); camera.lookAt(0, cam.y + cam.tall * 0.06, 0); camera.setViewOffset(W, H, 0, 0, w, h); sky.dome.position.copy(camera.position);
  if (Math.abs(spin) > 0.0005) spin *= 0.9;
  const wave = clock - waveAt < 2.6, j = clock - hop, y = !calm && j < 0.32 ? Math.sin((j / 0.32) * Math.PI) * 2.6 : 0;
  pose(me, wave ? "wave" : "idle", t, 0); me.root.position.y = y; me.root.rotation.y = turn;
  if (!calm) deck.tick(t); renderer.render(scene, camera);
  tip.set(0, look.species === "beast" && look.ear !== "dog" ? 43 : ["none", "goggles", "circlet"].includes(look.hat) ? 37 : 39, 0).project(camera); const g = $("tag"); g.style.transform = `translate(${Math.round(((tip.x + 1) / 2) * w - g.offsetWidth / 2)}px,${Math.max(64, Math.round(((1 - tip.y) / 2) * h - g.offsetHeight))}px)`;
  const q = queue.shift(); if (q?.c.isConnected) { shoot(q); q.c.dataset.key = q.key; }
}
dress(); panel(); $("wait").remove(); renderer.setAnimationLoop(frame);
window.sample = { st, set(k, v) { if (k === "tab") { tab = v; panel(); } else if (k === "look") choose(decode(v)); else if (k === "turn") turn = v; }, idle: () => queue.length === 0, info: () => renderer.info.render, code: () => encode(look) };
