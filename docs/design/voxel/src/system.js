// 見本帳。素材と時刻の絵は、町と同じ部品と塗りで、その場で描く。
import * as THREE from "three";
import { RAMPS, SKINS, HAIRS, TIMES } from "./palette.js";
import { Grid, lamps, solidify } from "./grid.js";
import { air, halos } from "./air.js";
import { ground, paint } from "./ground.js";
import { belfry, brick, cypress, lamp, tree } from "./pieces.js";
import { house, workshop } from "./buildings.js";
import { planks, plaster, lime, tileOf } from "./kit.js";
import { cloth } from "./vox.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { CAST } from "./outfits.js";
import { barrel, crate, place } from "./stage.js";

const $ = id => document.getElementById(id), el = (tag, html, cls = "") => Object.assign(document.createElement(tag), { innerHTML: html, className: cls });
const css = getComputedStyle(document.documentElement), token = n => css.getPropertyValue(n).trim();
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
function snap(canvas, scene, camera, w, h) { renderer.setSize(w, h, false); renderer.render(scene, camera); canvas.width = w; canvas.height = h; canvas.getContext("2d").drawImage(renderer.domElement, 0, 0); }
const add = (to, o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; to.add(o); return o; };
function person(to, i, x, z, ry) { const a = build(typeof i === "number" ? CAST[i] : i); pose(a, "idle", 0.8, 0); a.root.traverse(o => (o.frustumCulled = false)); return add(to, a.root, x, 0, z, ry); }

// 時刻
{
  const names = { morning: "朝", day: "昼", dusk: "夕", night: "夜" }, scene = new THREE.Scene(), sky = air(scene), camera = new THREE.PerspectiveCamera(32, 16 / 9, 4, 9000);
  add(scene, solidify(ground(Array.from({ length: 16 }, (_, r) => (r < 4 ? "g" : "p").repeat(30)))), -345, 0, -190);
  add(scene, solidify(workshop({ kind: "shop", level: 3, mat: "rose", roof: "sea", seed: 4 })), -92, 0, -52); add(scene, solidify(house({ mat: "ochre", seed: 2 })), 14, 0, -62); add(scene, solidify(house({ mat: "mist", shut: "red", seed: 5, floors: 3 })), 92, 0, -78);
  for (const [x, z, s] of [[-172, -80, 1], [55, -92, 2], [150, -60, 3]]) add(scene, solidify(cypress(s)), x, 1, z);
  for (const x of [-30, 62]) add(scene, solidify(lamp()), x, 0, 16);
  scene.add(halos([[-30, 41, 16], [62, 41, 16]]));
  person(scene, 0, 4, 34, 0.5); person(scene, 1, 28, 38, -0.5); place(scene, crate(13, "red:2"), 96, 0, 8, 0.2); place(scene, barrel(), -58, 0, 14);
  sky.focus(new THREE.Vector3(0, 20, 0), 210); camera.position.set(20, 74, 300); camera.lookAt(0, 48, 0);
  for (const k in TIMES) { sky.set(k); const f = el("figure", `<canvas role="img" aria-label="${names[k]}の町"></canvas><figcaption>${names[k]} <code>${k}</code></figcaption>`); $("times").append(f); snap(f.firstChild, scene, camera, 1120, 630); if (k === "day") $("over").style.backgroundImage = `url(${f.firstChild.toDataURL("image/jpeg", 0.85)})`; }
}

lamps(0);

// 明るい台。大きさと素材で使う
const booth = () => { const s = new THREE.Scene(), k = new THREE.DirectionalLight("#ffe9c4", 2.6); k.position.set(-60, 90, 100); s.add(new THREE.HemisphereLight("#dfeaff", "#8a6a5c", 1.9), k); return s; };

// 大きさ
{
  const scene = booth(), T = 23, W = 28 * T, H = 10 * T, items = [["住人", person(scene, { ...CAST[0], species: "human", hat: "none" }, 0, 0, 0.3)], ["街灯", solidify(lamp())], ["木", solidify(tree(0))], ["家（2 階）", solidify(house({ mat: "ochre", seed: 2 }))], ["鐘楼", solidify(belfry(5))]];
  const xs = [2.4, 5.6, 9.2, 14.6, 22].map(n => n * T - W / 2), c = $("scale"), camera = new THREE.OrthographicCamera(-W / 2, W / 2, H - T, -T, 1, 2000); camera.position.set(0, 0, 900);
  items.forEach(([, o], i) => add(scene, o, xs[i], 0, 0, i ? 0 : 0.3));
  const w = 1680, h = Math.round((w * H) / W), u = w / W, y = v => h - (v + T) * u; snap(c, scene, camera, w, h);
  const g = c.getContext("2d"), at = v => g.fillRect(0, Math.round(y(v)), w, 2); g.globalCompositeOperation = "destination-over"; g.fillStyle = "rgb(246 240 226/.16)"; for (let i = 1; i < 9; i++) at(i * T);
  g.fillStyle = token("--nm-role-surface-panel"); g.fillRect(0, 0, w, h); g.globalCompositeOperation = "source-over";
  g.fillStyle = token("--nm-role-text-muted"); g.fillRect(0, Math.round(y(0)), w, 3); g.textAlign = "center"; g.font = `28px ${token("--nm-font-family")}`; g.fillStyle = token("--nm-role-text");
  const tall = items.map(([, o]) => new THREE.Box3().setFromObject(o).max.y / T); items.forEach(([n], i) => g.fillText(`${n} ${tall[i].toFixed(1)} マス`, (xs[i] + W / 2) * u, h - 18));
  c.setAttribute("role", "img"); c.setAttribute("aria-label", items.map(([n], i) => `${n} ${tall[i].toFixed(1)} マス`).join("、"));
}

// 素材。塗り方は、町で実際に使う関数
const wall = m => plaster(m, 7), cube = (m, base, lo) => (u, y) => brick(m, u, y, { w: 11, h: 7, seed: 3, base }) ?? `${m}:${lo}`, flat = f => (u, y) => f(u, y), clothOf = m => { const f = cloth(m, 0, 23); return (u, y) => f(u, y, 0); };
const metal = m => (u, y) => { const a = u % 12, b = y % 12; return `${m}:${a === 0 || b === 0 ? 0.75 : (a === 2 || a === 10) && (b === 2 || b === 10) ? 3 : b === 11 ? 2.5 : 2}`; };
const GROUPS = [
  ["壁", { lime: ["石灰岩", (u, y) => lime(u, y, 3)], rose: ["漆喰 薔薇", wall("rose")], ochre: ["漆喰 黄土", wall("ochre")], sage: ["漆喰 若葉", wall("sage")], mist: ["漆喰 霧", wall("mist")] }],
  ["石と地面", { cream: ["広場の敷石", (u, y) => paint.p(u, y) ?? "stone:1"], stone: ["砂岩", cube("stone", 2, 0.75)], slate: ["粘板岩", cube("slate", 2, 0.5)], grass: ["草", flat(paint.g)], soil: ["土", flat(paint.r)], water: ["水", flat(paint.w)] }],
  ["木と縄", { timber: ["材木", planks], deck: ["甲板", (u, y) => `deck:${y % 6 === 5 ? 0 : [1, 2, 1, 3][Math.floor(y / 6) % 4]}`], leather: ["革と樽", (u, y) => `leather:${u % 6 === 0 ? 0 : y > 18 ? 2 : 1}`], hide: ["煉瓦となめし革", cube("hide", 1.6, 0.5)], rope: ["縄と砂", (u, y) => `rope:${(u + y) % 6 < 3 ? 1 : 2}`] }],
  ["瓦と布", { red: ["赤瓦", tileOf("red", 2)], plum: ["葡萄", tileOf("plum", 2)], sea: ["海", clothOf("sea")], navy: ["紺", clothOf("navy")], green: ["緑", clothOf("green")], violet: ["菫", clothOf("violet")], dark: ["黒", clothOf("dark")] }],
  ["金属と灯り", { gold: ["金", metal("gold")], steel: ["鋼", metal("steel")], bronze: ["青銅の丸屋根", tileOf("bronze", 4)], pane: ["窓", (u, y) => (u % 8 === 0 || y % 8 === 0 ? "slate:0.5" : "pane:1.5")], glow: ["灯り", () => "glow:2"], board: ["深緑の板", clothOf("board")] }],
];
{
  const scene = booth(), eye = new THREE.PerspectiveCamera(20, 1.15, 4, 500), N = 23; eye.position.set(62, 62, 96); eye.lookAt(0, 10.5, 0);
  const left = new Set(Object.keys(RAMPS)), card = (to, canvas, ramp, name, id) => { const d = el("div", `<div class="steps">${ramp.map(c => `<i style="background:${c}" title="${c}"></i>`).join("")}</div><div class="name">${name}<code>${id}</code></div>`); if (canvas) d.prepend(canvas); to.append(d); };
  const grid = title => { const g = el("div", "", "mats"); $("mats").append(el("h3", title), g); return g; };
  for (const [title, mats] of GROUPS) {
    const to = grid(title);
    for (const [id, [name, f]] of Object.entries(mats)) {
      left.delete(id); const g = new Grid(0, 0, 0, N, N, N), solid = `${id}:1`;
      g.box(0, 0, 0, N, N, N, (x, y, z) => (y === N ? f(x, z) : z === N ? f(x, y) : x === N ? f(N - z, y) : null) ?? solid);
      const o = solidify(g), c = document.createElement("canvas"); o.position.set(-N / 2, 0, -N / 2); scene.add(o); snap(c, scene, eye, 368, 320); scene.remove(o); o.traverse(m => m.geometry?.dispose()); card(to, c, RAMPS[id], name, id);
    }
  }
  if (left.size) throw new Error(`見本帳に無い素材: ${[...left]}`);
  const skin = grid("住人の肌"), hair = grid("住人の髪"); for (const k in SKINS) card(skin, null, SKINS[k], "", k); for (const k in HAIRS) card(hair, null, HAIRS[k], "", k);
}

// 画面の色
const ROLES = { "surface-panel": "板の地", "surface-well": "板の中のくぼみ", "surface-raised": "ふつうのボタン", "surface-overlay": "町に重ねる板", text: "本文", "text-muted": "補足", "text-disabled": "押せない", accent: "主な操作・選んだもの", "text-on-accent": "金の上の文字", focus: "キーボードの焦点", positive: "つながっている・声が入っている", danger: "切れた・誤りの目印", "danger-text": "誤りの文", "bubble-bg": "吹き出しの地", "bubble-text": "吹き出しの文字", "nameplate-bg": "名札の地", "nameplate-text": "名札の文字", "nameplate-self": "自分の名札の縁", "board-bg": "木の掲示板", "board-text": "掲示板の墨", "board-mark": "掲示板の印" };
for (const [k, name] of Object.entries(ROLES)) $("roles").append(el("div", `<i style="background:var(--nm-role-${k})"></i><span>${name}<code>${k}</code></span>`, "role"));
const probe = document.body.appendChild(document.createElement("i")); probe.hidden = true;
const lum = role => { probe.style.color = `var(--nm-role-${role})`; const [r, g, b] = getComputedStyle(probe).color.match(/\d+/g).map(n => ((n /= 255) <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
for (const [a, b] of [["text", "surface-panel"], ["text-muted", "surface-panel"], ["text-muted", "surface-raised"], ["danger-text", "surface-panel"], ["text-on-accent", "accent"], ["bubble-text", "bubble-bg"], ["board-text", "board-bg"]]) {
  const [x, y] = [lum(a), lum(b)], r = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  $("pairs").tBodies[0].append(el("tr", `<td class="a"><span style="background:var(--nm-role-${b});color:var(--nm-role-${a})">港の朝</span></td><td><code>${a}</code></td><td><code>${b}</code></td><td>${r.toFixed(1)}</td>`));
}
for (const [k, use] of [["title", "板の見出し"], ["body", "本文と入力欄と主な操作"], ["label", "ボタンと名札と吹き出し"], ["caption", "タブの下の字と時刻"]]) $("type").append(el("div", `<code>${k} ${token(`--nm-font-${k}`)}</code><span style="font-size:var(--nm-font-${k})">${use}</span>`));
for (const [k, use] of [["small", "色の升"], ["control", "ボタンと入力欄"], ["panel", "板とタブの台"], ["sheet", "画面の端の大きな板"], ["round", "スイッチ"]]) $("radius").append(el("div", `<i style="border-radius:var(--nm-radius-${k})"></i>${use}<code>${k} ${token(`--nm-radius-${k}`)}</code>`));
$("tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) for (const o of $("tabs").children) o.setAttribute("aria-pressed", String(o === b)); });
window.sample = { ready: true };
