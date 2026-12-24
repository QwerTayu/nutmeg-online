// ペットと使い魔。どの種類も creature(kind, coat) で作り、猫と犬（extras.js の pet）と同じ使い方をする。
// 種類・大きさ・癖・眠り方は、どれも決まる前の案（WORLD_CONCEPT.md の「ペット」の項）。赤い首巻きと金の札は、持ち主がいる印
import * as THREE from "three";
import { Grid, solidify, hash } from "./grid.js";
import { q, mod } from "./kit.js";
import { halos } from "./air.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { CAST } from "./outfits.js";
import { house } from "./buildings.js";
import { crate, barrel, place } from "./stage.js";
import * as E from "./extras.js";

const S = Math.sin, C = Math.cos, up = x => Math.max(0, x), LR = [["L", 1], ["R", -1]];
// たまに素早く動いて戻る（耳・まばたき）
const flick = (t, every, len, off = 0) => { const k = mod(t + off, every); return k < len ? S((k / len) * Math.PI) : 0; };
// ときどき長めに続ける癖。0 → 1 → 0 で、間は 1 のまま
const spell = (t, every, len, off = 0) => { const k = mod(t + off, every) / len, e = Math.min(1, Math.min(k, 1 - k) * 5); return k > 1 ? 0 : e * e * (3 - 2 * e); };
// 毛や肌の塗り。2 ボクセルの塊で段を揺らす
const fur = (m, lv = 2) => (x, y, z) => `${m}:${q(lv + (hash(x >> 1, y >> 1, z >> 1) > 0.8 ? 0.25 : 0))}`;
// 辺の 1 マスを落とした塊。n = 3 なら角だけ落とす
const lump = (g, x0, y0, z0, x1, y1, z1, c, n = 2) => g.box(x0, y0, z0, x1, y1, z1, (x, y, z) => ((x === x0 || x === x1) + (y === y0 || y === y1) + (z === z0 || z === z1) >= n ? null : typeof c === "function" ? c(x, y, z) : c));
// 目と、閉じたときのまぶたの線。side は顔の横（x は頭の横の面）、front は顔の前（z は前の面）
const side = (x, y, z, c) => [["eyeL", "head", [x - 0.6, y, z], g => g.box(0, 0, 0, 0, 1, 1, "dark:0").set(0, 1, 1, "cream:3")], ["lidL", "head", [x - 0.6, y, z], g => g.box(0, 0, -1, 0, 0, 1, c)]];
const front = (to, x, y, z, c, w = 2) => [["eyeL", to, [x, y, z - 0.4], (g, s) => { g.box(0, 0, 0, w - 1, 1, 0, "dark:0"); if (w > 1) g.set(s > 0 ? 0 : 1, 1, 0, "cream:3"); }], ["lidL", to, [x, y, z - 0.4], g => g.set(-1, 1, 0, c).set(0, 0, 0, c).set(1, 1, 0, c)]];

// 節を組む。parts は [名前, 親, 付け根の位置, 形] の並びで、名前が L で終わる節は、右（R）も鏡写しで作る。
// 節ごとに描くと 1 匹で 10 回を超えるので、骨に付けて 1 枚の面にまとめる。描くのは 1 回、光る所があれば 2 回
const skins = new Map(), skin = m => skins.get(m) ?? skins.set(m, m.clone()).get(m), cells = () => new Grid(-16, -16, -16, 15, 16, 16);
function rig(parts) {
  const root = new THREE.Group(), n = {}, bones = [], bag = new Map();
  const node = (k, parent, at, draw, flip) => {
    const b = (n[k] = new THREE.Bone()), i = bones.push(b) - 1; b.at = at; (n[parent] ?? root).add(b);
    if (!draw) return;
    let g = cells(); draw(g, flip ? -1 : 1);
    if (flip) { const m = cells(), [w, , d] = g.size; g.data.forEach((c, j) => c && m.set(15 - (j % w), Math.floor(j / w / d) - 16, (Math.floor(j / w) % d) - 16, g.names[c])); g = m; }
    // 重なった節の面が同じ平面に並んでちらつかないよう、節ごとにごくわずかにふくらませる
    const made = solidify(g).children, box = new THREE.Box3(); made.forEach(({ geometry: a }) => { a.computeBoundingBox(); box.union(a.boundingBox); });
    const mid = box.getCenter(new THREE.Vector3()).toArray(), fat = (i % 6) * 0.012;
    for (const { geometry: a, material: m } of made) {
      const o = bag.get(m) ?? bag.set(m, { position: [], normal: [], color: [], bone: [], index: [] }).get(m), first = o.bone.length;
      a.attributes.position.array.forEach((v, j) => o.position.push(v + Math.sign(v - mid[j % 3]) * fat));
      for (const v of ["normal", "color"]) for (const x of a.attributes[v].array) o[v].push(x);
      for (let j = 0; j < a.attributes.position.count; j++) o.bone.push(i);
      for (const j of a.index.array) o.index.push(first + j);
    }
  };
  const other = k => (k?.endsWith("L") ? k.slice(0, -1) + "R" : k);
  for (const [k, parent, at, draw] of parts) { node(k, parent, at, draw); if (k.endsWith("L")) node(other(k), other(parent), [-at[0], at[1], at[2]], draw, true); }
  const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  for (const [m, o] of bag) {
    const g = new THREE.BufferGeometry(), put = (k, v, s) => g.setAttribute(k, new THREE.Float32BufferAttribute(v, s));
    put("position", o.position, 3); put("normal", o.normal, 3); put("color", o.color, 3); put("skinWeight", o.bone.flatMap(() => [1, 0, 0, 0]), 4);
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(o.bone.flatMap(i => [i, 0, 0, 0]), 4)); g.setIndex(o.index);
    const mesh = new THREE.SkinnedMesh(g, skin(m)); mesh.castShadow = mesh.receiveShadow = !m.isMeshBasicMaterial; mesh.bind(skeleton, new THREE.Matrix4()); root.add(mesh);
  }
  return { root, n, bones };
}
// 使わない節（閉じた目・消えた火の粉など）は、大きさ 0 で隠す。形の大きさは変えない
const show = (b, on) => b.scale.setScalar(on ? 1 : 0);
const blink = (n, shut) => { for (const [s] of LR) { show(n["eye" + s], !shut); show(n["lid" + s], shut); } };

const KINDS = {
  // 兎。前半分と鼻すじの白い、2 色の毛。跳ねて進む
  rabbit: {
    coats: [["leather", "cream"], ["slate", "cream"]],
    parts: (a, b) => [
      ["base", null, [0, 0, 0]],
      ["body", "base", [0, 4, -4], g => {
        const c = (x, y, z) => (z > 2 + (hash(y >> 1, x > 0 ? 1 : 2) > 0.5 ? 1 : 0) ? `${b}:2.5` : y < -1 ? `${a}:1.25` : fur(a, y > 3 ? 2 : 1.75)(x, y, z));
        lump(g, -3, -2, -3, 2, 5, 5, c); lump(g, -2, -1, -2, 1, 6, 3, c);
      }],
      ["tail", "body", [0, 2, -3], g => lump(g, -2, -2, -3, 1, 1, 0, `${b}:3`)],
      ["chest", "body", [0, 1, 4], g => { lump(g, -3, -3, -1, 2, 3, 5, `${b}:2.5`); g.box(-3, 2, 0, 2, 3, 3, "red:2").box(-2, 1, 6, 1, 2, 6, "red:2").box(-1, 0, 7, 0, 1, 7, "gold:2.5"); }],
      ["head", "chest", [0, 4, 4], g => {
        lump(g, -4, -2, -3, 3, 4, 4, (x, y, z) => (Math.abs(x + 0.5) < (y > 2 ? 1 : 2) && z > -1 ? `${b}:2.75` : y < 0 && z > 1 ? `${b}:2.5` : fur(a, y > 3 ? 2 : 1.75)(x, y, z)));
        g.box(-2, -2, 5, 1, 0, 5, `${b}:2.75`).set(-1, 0, 6, "rose:1.5").set(0, 0, 6, "rose:1.5");
      }],
      ...side(4, 1, 2, `${a}:0`),
      // 耳は、内側を 1 マスくぼませる
      ["earL", "head", [2, 4, -1], g => g.box(-1, 0, 0, 1, 6, 0, `${a}:1.75`).set(0, 7, 0, `${a}:2`).box(0, 1, 0, 0, 5, 0, "rose:2").box(0, 0, -1, 0, 6, -1, `${a}:1.5`).box(-1, 0, 1, -1, 5, 1, `${a}:2`).box(1, 0, 1, 1, 5, 1, `${a}:1.5`)],
      ["hindL", "base", [3, 5, -3], g => { lump(g, -1, -3, -3, 1, 3, 3, (x, y) => `${a}:${y > 1 ? 2.25 : 1.75}`); g.box(-1, -5, -3, 1, -4, 4, (x, y, z) => (z > 2 ? `${b}:2.75` : `${a}:1.5`)).box(-1, -5, 5, 1, -5, 5, `${b}:2.5`); }],
      ["foreL", "chest", [2, -1, 4], g => g.box(-1, -4, -1, 0, 0, 0, `${b}:2.25`).box(-1, -4, 1, 0, -4, 1, `${b}:3`)],
    ],
    pose(n, t, mode) {
      if (mode === "sleep") { // 足をたたみ、耳を背に寝かせる
        n.base.position.y = -1; n.head.position.y -= 3 - S(t * 1.4) * 0.15; n.head.position.z += 1; n.head.rotation.x = 0.12;
        for (const [s, i] of LR) { n["ear" + s].rotation.set(-1.75, 0, i * -0.15); n["fore" + s].rotation.x = -1.4; } blink(n, true); return;
      }
      if (mode === "walk") {
        const p = t * 9, y = up(S(p)), v = C(p); n.base.position.y = y * 6; n.body.rotation.x = -v * 0.22; n.head.rotation.x = v * 0.2;
        for (const [s] of LR) { n["hind" + s].rotation.x = up(S(p + 0.6)) * 1.1 - up(-S(p + 0.4)) * 0.25; n["fore" + s].rotation.x = -up(S(p - 0.2)) * 0.9 + up(-v) * 0.3; n["ear" + s].rotation.x = -0.25 - y * 0.6; } blink(n, false); return;
      }
      // 癖: 後ろ足で立って、まわりを見る
      const k = spell(t, 9, 3.4, 8.2); n.body.rotation.x = -0.75 * k; n.head.rotation.x = 0.62 * k; n.head.rotation.y = S(t * 0.8) * 0.25 + S(t * 2.1) * 0.35 * k; n.head.position.z += Math.abs(S(t * 14)) * 0.12;
      for (const [s, i] of LR) { n["fore" + s].rotation.x = 0.5 * k; n["ear" + s].rotation.set(-0.12, 0, i * ((i < 0 ? -0.32 : -0.1) + flick(t, i < 0 ? 4.3 : 6.1, 0.3) * 0.3)); } blink(n, mod(t, 4.1) < 0.12);
    },
  },
  // 梟。地中海の古い町にすむ、耳の羽の立った小さな梟を手本にする。よちよち歩く
  owl: {
    coats: [["timber", "cream"], ["slate", "lime"]],
    parts: (a, b) => [
      ["base", null, [0, 0, 0]],
      ["body", "base", [0, 2, 0], g => {
        lump(g, -4, 2, -4, 3, 8, 3, fur(a, 1.25)); lump(g, -3, 0, -3, 2, 2, 3, `${a}:1`);
        // 胸の白い羽。段ごとに半分ずらした筋
        lump(g, -3, 1, 4, 2, 7, 4, (x, y) => (mod(y, 2) === 0 && mod(x + (mod(y, 4) ? 1 : 3), 4) < 2 ? `${a}:1` : `${b}:2.5`), 3);
        g.box(-4, 8, -4, 3, 8, 4, "red:2").box(-5, 8, -3, -5, 8, 3, "red:1.75").box(4, 8, -3, 4, 8, 3, "red:1.75").box(-1, 6, 5, 0, 7, 5, "gold:2.5");
      }],
      ["tail", "body", [0, 1, -4], g => g.box(-2, -2, -2, 1, 1, 0, (x, y) => `${a}:${y < -1 ? 2 : x & 1 ? 1 : 1.25}`)],
      ["head", "base", [0, 11, 0], g => {
        lump(g, -5, 0, -4, 4, 5, 3, fur(a, 1.5)); lump(g, -4, 6, -3, 3, 6, 2, `${a}:1.75`, 3);
        // 顔の皿。目と嘴を囲む
        g.box(-5, 0, 4, 4, 5, 4, (x, y) => ((x === -5 || x === 4) && (y === 0 || y === 5) ? null : `${b}:${y > 4 ? 2 : 2.5}`)).box(-1, 4, 4, 0, 6, 4, `${a}:1.25`);
        g.box(-1, 2, 5, 0, 2, 5, "gold:1.75").box(-1, 1, 5, 0, 1, 6, "gold:1.75").box(-1, 0, 6, 0, 0, 6, "gold:0.75");
      }],
      ["eyeL", "head", [1, 2, 4.6], (g, s) => g.box(0, 0, 0, 2, 2, 0, (x, y) => (x < 2 && y ? "dark:0" : "gold:2")).set(s > 0 ? 0 : 1, 2, 0, "cream:3")],
      ["lidL", "head", [1, 2, 4.6], g => g.box(0, 0, 0, 2, 0, 0, `${a}:0.25`)],
      ["tuftL", "head", [4, 6, 0], g => g.box(-2, -1, -1, 0, 0, 0, `${a}:1.25`).box(-1, 1, -1, 1, 1, 0, `${a}:1.5`).box(0, 2, -1, 1, 2, 0, `${a}:1.25`).set(1, 3, -1, `${b}:2`).set(2, 4, -1, `${b}:2.5`)],
      ["wingL", "body", [4, 7, 0], g => {
        for (let y = -7; y <= 0; y++) g.box(0, y, y < -5 ? -5 : -4, 0, y, y < -5 ? -1 : y < -2 ? 1 : 2, (x, _, z) => `${a}:${y < -5 ? 0.5 : mod(z, 2) ? 1 : 1.5}`);
        for (let y = -4; y <= 0; y++) g.box(1, y, -3, 1, y, y < -2 ? 0 : 1, (x, _, z) => (y + z === -3 ? `${b}:2.75` : `${a}:${y === -4 ? 1 : 1.75}`));
      }],
      ["footL", "base", [2, 2, 0], g => g.box(-1, -1, -1, 0, 0, 0, `${b}:2`).box(-2, -2, -1, 1, -2, 1, (x, y, z) => (z < 0 && x !== 0 && x !== -1 ? null : z === 1 ? "gold:1.25" : "gold:1.75")).set(-2, -2, 2, "gold:1").set(1, -2, 2, "gold:1")],
    ],
    pose(n, t, mode) {
      if (mode === "sleep") { // 首をうずめ、羽をふくらませる
        const b = S(t * 1.2) * 0.12; n.head.position.y -= 1.6 - b; n.head.rotation.set(0.16, 0, 0.07); for (const [s, i] of LR) { n["tuft" + s].rotation.z = i * -0.45; n["wing" + s].rotation.z = i * (0.08 + b * 0.1); } blink(n, true); return;
      }
      if (mode === "walk") { // 体を左右に傾ける。頭は水平のまま
        const p = t * 9, s = S(p); n.base.rotation.z = s * 0.12; n.base.position.y = Math.abs(s) * 0.4; n.head.rotation.z = -s * 0.12; n.body.rotation.y = s * 0.12;
        for (const [k, i] of LR) { n["foot" + k].position.y += up(s * i) * 1.6; n["foot" + k].position.z += C(p) * i * 1.4; n["wing" + k].rotation.z = i * (0.3 + Math.abs(s) * 0.15); } blink(n, false); return;
      }
      // 癖: 首をゆっくり大きく傾げる
      n.head.rotation.set(0, S(t * 0.5) * 0.5, spell(t, 7, 2.6, 6.2) * 0.5 - spell(t, 7, 2, 2.4) * 0.4); n.tuftL.rotation.z = flick(t, 5.3, 0.4) * 0.3; n.tuftR.rotation.z = -flick(t, 6.7, 0.4) * 0.3; blink(n, mod(t, 3.7) < 0.16);
    },
  },
  // 亀。地中海の岸にすむ陸の亀。黄色い甲羅の板を 1 枚ずつ盛り上げ、暗い継ぎ目を沈める
  turtle: {
    coats: [["ochre", "sage"], ["green", "rope"]],
    parts: (a, b) => {
      // 甲羅の高さ。真ん中の列 3 枚、継ぎ目、半分ずらした脇の板の順
      const top = (u, v) => (u < 2 ? (v === 2.5 ? 5 : v < 2 ? 7 : v < 5.5 ? 6 : v < 7 ? 4 : 0) : u === 2.5 ? (v < 5 ? 4 : v < 6.5 ? 3 : 0) : u < 5 ? (v === 0.5 ? 4 : v < 5 ? 5 : v < 6 ? 3 : v < 7 && u < 4 ? 2 : 0) : u < 6 && v < 5 ? (v === 0.5 ? 2 : 3) : 0);
      const seam = (u, v) => u === 2.5 || (u < 2 && v === 2.5) || (u > 3 && v === 0.5), spot = (u, v) => (u < 1 && (v < 1 || v === 4.5)) || (u > 3 && u < 5 && v > 2 && v < 4);
      return [
        ["base", null, [0, 0, 0]],
        ["shell", "base", [0, 3, 0], g => {
          for (let x = -7; x < 7; x++) for (let z = -8; z < 8; z++) {
            const u = Math.abs(x + 0.5), v = Math.abs(z + 0.5), r = (u / 7.1) ** 2 + (v / 8.2) ** 2, h = top(u, v); if (r > 1) continue;
            if (r < 0.7) g.set(x, -1, z, `${b}:1`); g.box(x, 0, z, x, 1, z, (_, y) => (mod(Math.floor(Math.atan2(z + 0.5, x + 0.5) * 3.8), 3) ? `${a}:${y ? 2.5 : 1.75}` : "leather:0.5"));
            if (h > 1) g.box(x, 2, z, x, h, z, (_, y) => (seam(u, v) || y < h - 1 ? "leather:0.25" : y === h && spot(u, v) ? "leather:0.75" : `${a}:${y === h ? 2.5 : 1.75}`));
          }
          g.cut(-3, -1, 5, 2, 3, 8).box(-3, 0, 4, 2, 3, 4, "leather:0");
        }],
        ["head", "base", [0, 5, 6], g => {
          g.box(-2, -2, -4, 1, 1, -1, `${b}:1.25`).box(-3, -2, -2, 2, 1, -1, "red:2").box(-1, -3, -1, 0, -3, -1, "gold:2.25");
          lump(g, -3, -2, 0, 2, 2, 5, (x, y, z) => (y < -1 ? `${b}:2.5` : fur(b, y > 1 ? 2 : 1.75)(x, y, z))); g.box(-2, -1, 6, 1, 0, 6, (x, y) => `${b}:${y ? 2.5 : 2}`);
        }],
        ...side(3, 0, 3, `${b}:0`),
        ...[["foreL", 4, 1.5], ["hindL", -5, 1.25]].map(([k, z, lv]) => [k, "base", [5, 3, z], g => { lump(g, -1, -3, -1, 1, 0, 1, `${b}:${lv}`); g.set(-1, -3, 2, "cream:2.75").set(1, -3, 2, "cream:2.75"); }]),
        ["tail", "base", [0, 3, -8], g => g.box(-1, -1, -1, 0, 0, 0, `${b}:1.5`).box(-1, -1, -2, 0, -1, -2, `${b}:1.25`)],
      ];
    },
    pose(n, t, mode) {
      if (mode === "sleep") { // 頭も足も甲羅に入れる
        n.shell.position.y -= 2 - S(t) * 0.1; n.head.position.y -= 2; n.head.position.z -= 4.4; for (const [s, i] of LR) { n["fore" + s].position.x -= i * 2; n["hind" + s].position.x -= i * 2; } n.tail.position.set(0, 2, -6); blink(n, true); return;
      }
      if (mode === "walk") {
        const s = S(t * 4), c = C(t * 4); n.base.rotation.z = s * 0.04; n.head.rotation.y = s * 0.12; n.head.position.z += Math.abs(c) * 0.6;
        [["foreL", 1], ["hindR", 1], ["foreR", -1], ["hindL", -1]].forEach(([k, i]) => { n[k].rotation.x = s * i * 0.5; n[k].position.y += up(c * i) * 0.8; }); blink(n, false); return;
      }
      // 癖: 首を引っ込め、ようすを見ながら出す
      const k = spell(t, 8, 3, 7); n.head.position.z -= k * 4; n.head.position.y -= k * 0.6; n.head.rotation.set(S(t * 0.9) * 0.08, S(t * 0.6) * 0.35 * (1 - k), 0); n.shell.position.y -= k * 0.7; n.tail.rotation.y = S(t * 3) * 0.3; blink(n, mod(t, 4.6) < 0.2);
    },
  },
  // 鸚鵡。船乗りの連れの鳥。冠羽を立て、長い尾を引く。連れて歩くときは飛ぶ
  parrot: {
    coats: [["red", "sea"], ["cream", "gold"]],
    parts: (a, b) => {
      const c = a === "red" ? "gold" : b, k = a === "cream" ? "slate" : "cream";
      return [
        ["base", null, [0, 0, 0]],
        ["body", "base", [0, 2, 0], g => { lump(g, -3, 0, -3, 2, 8, 2, (x, y, z) => (y < 2 ? `${a}:1.5` : fur(a, 2)(x, y, z))); lump(g, -2, 1, 3, 1, 6, 3, `${a}:2.5`, 3); }],
        ["tail", "body", [0, 2, -3], g => g.box(-2, 0, -9, 1, 0, 0, (x, _, z) => (x === -2 || x === 1 ? (z < -7 ? null : `${b}:1.5`) : z < -5 ? `${b}:2.25` : `${a}:${z & 2 ? 1.5 : 2}`)).box(-1, 1, -4, 0, 1, 0, `${a}:2`)],
        ["head", "body", [0, 8, 0], g => {
          lump(g, -4, 0, -3, 3, 5, 3, (x, y, z) => (Math.abs(x + 0.5) > 3 && y > 0 && y < 5 && z > -2 ? "cream:2.5" : fur(a, y > 3 ? 2.5 : 2)(x, y, z)));
          g.box(-2, 2, 4, 1, 4, 4, `${k}:2.5`).box(-1, 1, 5, 0, 4, 5, `${k}:2.75`).box(-1, 1, 6, 0, 3, 6, `${k}:2.5`).box(-1, 0, 6, 0, 0, 6, "dark:1").box(-1, 0, 4, 0, 1, 4, "dark:1");
        }],
        ...side(4, 2, 0, "dark:1"),
        ["crest", "head", [0, 5, -1], g => { [[0, 0, 2, 2], [1, -1, 2, 2], [2, -2, 2, 2], [3, -3, 1, 1], [4, -4, 1, 1]].forEach(([y, z, d, w]) => g.box(-w, y, z, w - 1, y, z + d, x => (y > 1 ? `${c}:${x === -w || x === w - 1 ? 2 : 2.75}` : `${a}:2`))); }],
        ["wingL", "body", [3, 7, 0], g => g.box(0, -6, -5, 1, 0, 0, (x, y, z) => (z > (y < -3 ? -2 : x ? -1 : 0) ? null : y > -2 ? `${a}:${x ? 2 : 1.5}` : y > -4 ? `${c}:${x ? 2.25 : 1.75}` : `${b}:${x ? 2 : 1.5}`))],
        ["tipL", "wingL", [0.5, -6, 0], g => { for (let y = 0; y <= 6; y++) g.box(0, y, y > 4 ? -4 : -5, 0, y, y > 4 ? -2 : y > 2 ? -1 : 0, `${b}:${y & 2 ? 1.5 : 2}`); }],
        // 左足だけの金の足環
        ["footL", "base", [2, 2, 0], (g, s) => { if (s > 0) g.box(-2, -1, -2, 1, -1, 1, "gold:2.25"); g.box(-1, -1, -1, 0, 0, 0, `${a}:1.25`).box(-1, -2, -2, -1, -2, 2, "slate:1").box(0, -2, -2, 0, -2, 1, "slate:1"); }],
      ];
    },
    pose(n, t, mode) {
      n.tail.rotation.x = -0.34;
      if (mode === "sleep") { // 片足で立ち、顔を羽へうずめる
        n.head.rotation.set(0.2, 1.5, 0.1); n.head.position.y -= 1; n.crest.rotation.x = -0.6; n.footR.position.y += 1; n.body.position.y -= 0.6 + S(t * 1.3) * 0.12; blink(n, true); return;
      }
      if (mode === "walk") { // 飛ぶ。体を寝かせ、尾を後ろへ伸ばす
        const p = t * 10.5, f = S(p); n.base.position.y = 20 - f * 1.4; n.body.rotation.x = 0.95; n.head.rotation.x = -0.85; n.tail.rotation.x = -0.85 + f * 0.05; n.crest.rotation.x = -0.4;
        for (const [k, i] of LR) { n["wing" + k].rotation.z = i * (1.55 + f * 0.7); n["tip" + k].rotation.z = i * (3.1 + S(p - 0.8) * 0.45); n["foot" + k].rotation.x = 1.2; n["foot" + k].position.y += 1; } blink(n, false); return;
      }
      // 癖: 体を左右に揺らして調子を取り、冠羽を立てる
      const k = spell(t, 6.5, 3.6, 6), s = S(t * 4.4); n.body.rotation.z = s * 0.2 * k; n.head.rotation.set(Math.abs(s) * 0.14 * k, S(t * 0.7) * 0.4 * (1 - k), -s * 0.1 * k); n.crest.rotation.x = -0.4 + k * 0.3 + flick(t, 5, 0.5) * 0.2; n.tail.rotation.y = -s * 0.12 * k; blink(n, mod(t, 3.3) < 0.12);
    },
  },
  // 子竜。緑青の銅の肌と、2 つ折りの赤い翼。まだ長くは飛べず、跳んで滑空する
  dragon: {
    coats: [["bronze", "red"], ["plum", "ochre"]],
    parts: (a, b) => {
      const spine = (g, y, z, n) => { for (let i = 0; i < n; i++) g.box(-1, y + i, z + i, 0, y + i, z + n - 1, `${b}:${i ? 2.5 : 1.75}`); };
      // 翼の膜。ends は、指の骨ごとの膜の長さ
      const web = (g, ends) => ends.forEach((e, x) => g.box(x, 0, e, x, 0, -1, `${b}:${x % 3 === 2 ? 1 : 2}`));
      const toes = (g, y) => g.box(-1, y, 2, 1, y, 2, x => (x ? "cream:2.75" : `${a}:1.25`));
      return [
        ["base", null, [0, 0, 0]],
        ["body", "base", [0, 5, 0], g => { lump(g, -4, -2, -5, 3, 3, 4, (x, y, z) => (y < 0 ? `${a}:1` : fur(a, y > 2 ? 1.75 : 1.5)(x, y, z))); g.box(-3, -2, -3, 2, -2, 3, "rope:1.5"); for (const z of [-5, -2, 1]) spine(g, 4, z, 2); }],
        ["neck", "body", [0, 3, 3], g => { lump(g, -3, -3, -2, 2, 4, 2, fur(a, 1.5)); g.box(-2, -4, 3, 1, 3, 3, (x, y) => `rope:${mod(y, 2) ? 2.25 : 1.5}`).box(-4, 0, -1, 3, 0, 3, "red:2").box(-1, -1, 4, 0, 0, 4, "gold:2.5"); spine(g, 3, -4, 2); }],
        ["head", "neck", [0, 4, 2], g => {
          lump(g, -4, -1, -3, 3, 4, 3, fur(a, 1.75)); lump(g, -3, -1, 4, 2, 1, 7, (x, y) => `${a}:${y > 0 ? 2.25 : 1.75}`, 3);
          for (const x of [-2, 1]) g.set(x, 2, 7, `${a}:2.5`).set(x, 1, 8, `${a}:0.5`); g.set(1, -2, 7, "cream:3").box(-1, 5, -2, 0, 5, 1, `${b}:1.75`).box(-1, 6, -2, 0, 6, -1, `${b}:2.5`);
          for (const x of [-4, 2]) g.box(x, 5, -2, x + 1, 5, -1, "rope:1.25").box(x, 6, -4, x + 1, 6, -2, "rope:1.75").box(x > 0 ? 3 : -4, 7, -5, x > 0 ? 3 : -4, 7, -4, "rope:2.75");
        }],
        ["jaw", "head", [0, -1, 0], g => g.box(-3, -1, 0, 2, -1, 6, "rope:2").box(-2, 0, 2, 1, 0, 5, "red:3")],
        ...front("head", 2, 2, 4, `${a}:0`),
        ["finL", "head", [4, 1, -1], g => g.box(0, -1, 0, 0, 2, 0, `${b}:1.5`).box(1, 0, 0, 1, 2, 0, `${b}:2`).box(2, 1, 0, 2, 3, 0, `${b}:2.5`)],
        ["wingL", "body", [3, 3, 1], g => { g.box(0, 0, 0, 5, 1, 1, `${a}:1.25`); web(g, [-3, -4, -5, -6, -5, -6]); }],
        ["tipL", "wingL", [6, 0.15, 0], g => { g.box(0, 0, 0, 5, 0, 1, `${a}:1.5`).box(0, 1, 1, 0, 2, 1, "rope:2.5"); web(g, [-6, -5, -6, -5, -4, -3]); }],
        ["foreL", "body", [3, -1, 3], g => toes(g.box(-1, -4, -1, 1, 0, 1, (x, y) => `${a}:${y < -2 ? 1 : 1.5}`), -4)],
        ["hindL", "body", [3, -1, -3], g => { lump(g, -1, -2, -2, 1, 3, 2, `${a}:1.75`); toes(g.box(-1, -4, -1, 1, -3, 1, `${a}:1`), -4); }],
        ["tail", "body", [0, 0, -4], g => { g.box(-2, -1, -4, 1, 1, 0, (x, y) => `${a}:${y < 0 ? 1 : 1.5}`); spine(g, 2, -4, 2); }],
        ["tail2", "tail", [0, 0, -4], g => g.box(-1, -1, -4, 0, 0, 0, (x, y) => `${a}:${y < 0 ? 1 : 1.75}`)],
        // 尾の先は、錨のように開く
        ["tail3", "tail2", [0, 0, -4], g => [[1, 3], [0, 3], [-1, 3], [-2, 2], [-3, 1], [-4, 1]].forEach(([z, w]) => g.box(-w, -1, z, w - 1, 0, z, (x, y) => (z > 0 && Math.abs(x + 0.5) < 2 ? null : `${b}:${y ? 1.5 : 2.25}`)))],
        ...[0, 1, 2, 3, 4].map(i => ["spark" + i, "head", [0, 0, 8], g => g.set(0, 0, 0, `glow:${[0, 1, 0.5, 1.5, 1][i]}`)]),
      ];
    },
    pose(n, t, mode) {
      const spark = k => { for (let i = 0; i < 5; i++) { const u = mod(t * 1.1 + i / 5, 1), b = n["spark" + i]; show(b, k > 0.5 && u < 0.85); b.position.set(S(i * 2.4 + u * 3) * (1 + u * 3), u * u * 6 - 1, 8 + u * 8); } };
      n.neck.rotation.x = 0.2; n.head.rotation.x = -0.2;
      if (mode === "sleep") { // 丸くなり、尾を体に巻く
        n.body.position.y = 2 + S(t * 1.1) * 0.1; n.neck.position.y -= 1.5; n.neck.rotation.set(1.3, 0, 0); n.head.rotation.set(-1.25, -0.25, 0); n.tail.rotation.y = -0.9; n.tail2.rotation.y = -1; n.tail3.rotation.y = -0.8;
        for (const [s, i] of LR) { n["fore" + s].rotation.x = -1.45; n["hind" + s].rotation.x = -1.3; n["wing" + s].position.y += 1; n["wing" + s].rotation.set(0.3, i * 1.15, i * 0.12, "ZYX"); n["tip" + s].rotation.y = i * 1.2; n["fin" + s].rotation.z = i * -0.5; } spark(0); blink(n, true); return;
      }
      if (mode === "walk") { // 跳ぶ → 翼を広げて滑る → 降りる
        const p = t * 7, y = up(S(p)), v = C(p); n.base.position.y = y * 8; n.body.rotation.x = -v * 0.2; n.head.rotation.x = -0.2 + v * 0.16; n.tail.rotation.x = v * 0.3; n.tail2.rotation.x = v * 0.35; n.tail3.rotation.x = v * 0.4;
        for (const [s, i] of LR) { n["wing" + s].rotation.set(0, i * 0.1, i * (0.35 + v * 0.75), "ZYX"); n["tip" + s].rotation.set(0, i * (0.9 - y * 0.8), i * v * 0.35); n["fore" + s].rotation.x = -y * 0.8 + up(-v) * 0.2; n["hind" + s].rotation.x = y * 0.9 - up(v) * 0.1; n["fin" + s].rotation.y = i * 0.4; } spark(0); blink(n, false); return;
      }
      // 癖: あくびをして、火の粉をこぼす
      const k = spell(t, 8, 2.8, 7.2); n.head.rotation.x = -0.2 - k * 0.45; n.jaw.rotation.x = k * 0.6; n.head.rotation.y = S(t * 0.7) * 0.35 * (1 - k); n.body.position.y += S(t * 2) * 0.12;
      for (const [s, i] of LR) { n["wing" + s].rotation.set(-1.05, i * 0.3, i * (0.75 + S(t * 1.8) * 0.05 + k * 0.2), "ZYX"); n["tip" + s].rotation.y = i * 0.75; n["fin" + s].rotation.y = i * (0.3 + flick(t, 3.9, 0.3) * 0.5); }
      n.tail.rotation.set(-0.12, S(t * 1.3) * 0.25, 0); n.tail2.rotation.set(0.15, S(t * 1.3 - 0.6) * 0.35, 0); n.tail3.rotation.set(0.5, S(t * 1.3 - 1.2) * 0.35, 0); spark(k); blink(n, k > 0.5 || mod(t, 3.9) < 0.14);
    },
  },
  // 灯りの妖精。町の街灯の笠をかぶり、蛾の羽で飛ぶ。竿の先の灯りを持って、街灯に火を入れて回る
  fairy: {
    coats: [["rose", "ochre"], ["bronze", "cream"]], light: "lamp",
    parts: (a, b) => {
      const wing = (g, rows, y) => rows.forEach((r, j) => [...r].forEach((c, x) => g.set(x, y - j, 0, { a: `${a}:${j > 4 ? 1.5 : 1.75}`, b: `${b}:2.75`, d: "slate:0.5", g: "gold:2" }[c])));
      return [
        ["base", null, [0, 0, 0]],
        ["body", "base", [0, 0, 0], g => {
          lump(g, -4, 0, -3, 3, 0, 2, `${a}:1.25`); lump(g, -3, 1, -3, 2, 1, 2, `${a}:1.75`); g.box(-3, 2, -2, 2, 3, 1, x => `${a}:${x === -3 || x === 2 ? 1.5 : 2}`).box(-2, 4, -2, 1, 4, 1, `${a}:2`); lump(g, -3, 5, -3, 2, 5, 2, `${b}:3`); g.box(-1, 3, 2, 0, 4, 2, "red:2").set(0, 2, 2, "red:2.5").set(-1, 4, 3, "gold:2.5");
        }],
        ["legL", "body", [1, 0, 0], g => g.box(0, -3, -1, 0, -1, -1, "slate:1.5").box(0, -4, -1, 0, -4, 0, "slate:0.5")],
        ["head", "body", [0, 6, 0], g => {
          lump(g, -4, 0, -3, 3, 5, 3, (x, y, z) => (z > 1 && y < 5 && Math.abs(x + 0.5) < 4 ? "rose:3" : `slate:${hash(x >> 1, y >> 1, z >> 1) > 0.7 ? 1.5 : 1}`)); g.box(-3, 4, 4, 2, 4, 4, x => (x === 0 ? null : "slate:1.25")).set(-3, 3, 4, "slate:1");
          for (const x of [-4, 3]) g.box(x, -1, 0, x, 1, 2, "slate:1.25").set(x, 0, 3, "rose:2");
        }],
        ...front("head", 2, 1, 4, "rose:0.5", 1),
        ["hat", "head", [0, 5, 0], g => { lump(g, -6, 0, -5, 5, 0, 5, "slate:1"); lump(g, -5, 1, -4, 4, 1, 4, "slate:2.25"); g.box(-3, 2, -2, 2, 2, 2, "slate:1.5").box(-2, 3, -1, 1, 3, 1, "slate:2.25").box(-1, 4, 0, 0, 5, 0, "gold:2"); }],
        ["feelL", "hat", [2, 2, 3], g => [[0, 0], [1, 1], [1, 2], [2, 3], [2, 4], [3, 5]].forEach(([x, y], i) => { g.set(x, y, 0, `${b}:2.25`); if (i > 1) g.set(x + 1, y, 0, `${b}:3`); })],
        ["armL", "body", [3, 4, 0], g => g.box(0, -3, -1, 1, 0, 0, `${a}:1.75`).box(0, -4, -1, 1, -4, 0, "rose:3")],
        ["staff", "body", [-5, 1, 2], g => g.box(0, -5, 0, 0, 13, 0, (_, y) => `timber:${y & 4 ? 1.5 : 2}`).box(-3, 13, 0, 0, 13, 0, "timber:1.75").box(0, 0, -1, 1, 1, -1, "rose:3")],
        ["lamp", "staff", [-3, 12, 0], g => g.set(0, 0, 0, "slate:0.5").box(-1, -1, -1, 1, -1, 1, "slate:1.75").box(-1, -4, -1, 1, -2, 1, (x, y, z) => (x && z ? "slate:0.75" : `glow:${y === -3 ? 2 : 1}`)).box(-1, -5, -1, 1, -5, 1, "slate:1")],
        ["wingL", "body", [1, 4, -4], g => wing(g, [".....aaaa.", "...aaaaaaa", "..aabbbbaa", ".aabbbdbba", "aabbbdgdba", "abbbbbdbba", "bbbbbbbbaa", ".bbbbbaaa."], 6)],
        ["tipL", "body", [1, 3, -4], g => wing(g, ["bbbbb...", "bbbbbba.", "bbbbbbaa", ".bbbbbaa", ".abbbaa.", "..aaaa..", "...aa..."], -1)],
        ...[0, 1, 2, 3, 4, 5].map(i => ["mote" + i, "base", [0, 0, 0], g => g.set(0, 0, 0, `glow:${1 + (i % 3) * 0.5}`)]),
      ];
    },
    pose(n, t, mode) {
      const mote = on => { for (let i = 0; i < 6; i++) { const u = mod(t * 0.45 + i / 6, 1), b = n["mote" + i]; show(b, on && u < 0.8); b.position.set(-8 + S(i * 2.1 + t) * 2 * (0.4 + u), 8 - u * 13, 2 + C(i * 1.7 + t * 0.8) * 2 * (0.4 + u)); } };
      if (mode === "sleep") { // 羽を閉じて座り、竿を肩に預ける
        n.base.position.y = 0.6; n.head.position.y -= 0.5 - S(t * 1.3) * 0.12; n.head.rotation.set(0.25, 0, 0.12); n.staff.rotation.z = -0.1; n.staff.position.y += 4;
        for (const [s, i] of LR) { n["leg" + s].rotation.x = -1.4; n["wing" + s].rotation.y = i * 1.1; n["tip" + s].rotation.y = i * 1.2; } mote(false); blink(n, true); return;
      }
      const w = mode === "walk", v = w ? 15 : 11, f = S(t * v); n.base.position.y = (w ? 17 : 15) + S(t * 1.9) * 1.2; n.body.rotation.x = w ? 0.3 : 0.05; n.head.rotation.x = w ? -0.2 : 0; n.base.rotation.y = w ? 0 : S(t * 0.6) * 0.2;
      for (const [s, i] of LR) { n["wing" + s].rotation.y = i * (0.55 + f * 0.45); n["tip" + s].rotation.y = i * (0.6 + S(t * v - 0.7) * 0.4); n["leg" + s].rotation.x = 0.25 + S(t * 1.9 + i) * 0.12 + (w ? 0.35 : 0); n["feel" + s].rotation.z = i * S(t * 2.3 + i) * 0.1; }
      // 癖: 灯りをゆすって、光の粉をこぼす
      const k = w ? 0 : spell(t, 6, 2.6, 5); n.armL.rotation.z = 0.35 + S(t * 1.4) * 0.1; n.armR.rotation.set(-0.7, 0, -0.2); n.staff.rotation.set(S(t * 9) * 0.14 * k, 0, 0.1); n.lamp.rotation.set(S(t * 2.6) * 0.15 + S(t * 9) * 0.3 * k, 0, S(t * 2.1) * 0.12); mote(true); blink(n, mod(t, 3.1) < 0.12);
    },
  },
  // 水母の精。傘を伸び縮みさせて宙を泳ぐ。傘の形を 3 つ作り、入れ替えて動かす
  jelly: {
    coats: [["mist", "plum"], ["rose", "violet"]],
    parts: (a, b) => {
      const ring = (k, n, r) => { const t = ((k + 0.5) / n) * Math.PI * 2; return [C(t) * r, -1, S(t) * r]; };
      const bell = (R, H) => g => {
        for (let y = 0; y <= H; y++) { const r = y ? R * Math.sqrt(1 - (y / (H + 0.7)) ** 2) + 0.2 : R; for (let x = -8; x < 8; x++) for (let z = -8; z < 8; z++) if (Math.hypot(x + 0.5, z + 0.5) <= r) g.set(x, y, z, y ? `${a}:${q(1.75 + (y / H) * 0.9)}` : `${b}:1.5`); }
        // 縁のひだと、傘に透ける四つ葉の光
        for (let i = 0; i < 48; i++) if (i % 6 < 4) { const [x, , z] = ring(i, 48, R - 0.4); g.set(Math.floor(x), -1, Math.floor(z), `${b}:${i % 6 < 2 ? 1.5 : 2}`); }
        for (const [x, z] of [[-3, -1], [-3, 0], [2, -1], [2, 0], [-1, -3], [0, -3], [-1, 2], [0, 2]]) for (let y = H; y > 0; y--) if (g.get(x, y, z)) { g.set(x, y, z, "glow:2.5"); break; }
      };
      return [
        ["base", null, [0, 0, 0]], ["bell0", "base", [0, 0, 0], bell(6.9, 5)], ["bell1", "base", [0, 0, 0], bell(6.1, 6)], ["bell2", "base", [0, 0, 0], bell(5.2, 7)],
        ...front("base", 2, 1, 0, `${b}:0`),
        ...Array.from({ length: 8 }, (_, i) => [[`t${i}`, "base", ring(i, 8, 4.6), g => g.box(-1, -4, -1, -1, 0, -1, `${b}:1.75`)], [`u${i}`, `t${i}`, [0, -4, 0], g => g.box(-1, -4 + (i % 3), -1, -1, 0, -1, (_, y) => `${b}:${y < -2 + (i % 3) ? 3 : 2.25}`)]]).flat(),
        ...[0, 1, 2, 3].map(i => [`arm${i}`, "base", ring(i, 4, 1.8), g => { for (let y = 0; y > -8; y--) g.box(y & 1 ? -1 : 0, y, -1, 0, y, y & 2 ? 0 : -1, `${a}:${y < -5 ? 3 : 2.5}`); }]),
      ];
    },
    pose(n, t, mode) {
      const w = mode === "walk", sleep = mode === "sleep", p = mod(t * (w ? 1.1 : 0.62), 1), k = p < 0.28 ? S((p / 0.28) * Math.PI / 2) : C(((p - 0.28) / 0.72) * Math.PI / 2), f = sleep ? 0 : k > 0.66 ? 2 : k > 0.3 ? 1 : 0;
      [0, 1, 2].forEach(i => show(n["bell" + i], i === f)); for (const [s] of LR) n["eye" + s].position.z = n["lid" + s].position.z = [5.6, 5, 4.4][f]; blink(n, sleep || mod(t, 4.3) < 0.14);
      // 癖: すぼめると浮き、開くと沈む。眠るときは、傘を地面に伏せる
      n.base.position.y = sleep ? 2 + S(t * 1.1) * 0.15 : (w ? 20 : 14) + S((p - 0.2) * Math.PI * 2) * 1.6; if (!sleep) n.base.rotation.set(w ? 0.35 : 0, S(t * 0.4) * 0.3, S(t * 0.7) * 0.06);
      for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2, v = sleep ? 0 : S(t * 2 + i) * 0.12, o = v + (sleep ? 1.45 : 0.42 - k * 0.5), u = v + (sleep ? 0.12 : k * 0.5 - 0.25); n["t" + i].rotation.set((w ? 0.5 : 0) - S(a) * o, 0, C(a) * o); n["u" + i].rotation.set(-S(a) * u, 0, C(a) * u); }
      for (let i = 0; i < 4; i++) { show(n["arm" + i], !sleep); n["arm" + i].rotation.set(S(t * 1.5 + i) * 0.14 + (w ? 0.5 : 0), 0, C(t * 1.3 + i * 2) * 0.12); }
    },
  },
  // 石の小さなゴーレム。円形闘技場の崩れた柱から生まれた。胴は溝のある柱、頭は柱頭。のしのし歩く
  golem: {
    coats: [["lime", "stone"], ["slate", "lime"]],
    parts: (a, b) => {
      const rock = (g, x0, y0, z0, x1, y1, z1, s, lv = 1.75) => lump(g, x0, y0, z0, x1, y1, z1, (x, y, z) => `${b}:${q(lv + (y === y1 ? 0.5 : y === y0 ? -0.5 : 0) + (hash(x >> 2, y >> 1, (z >> 2) + s) - 0.5) * 0.5)}`);
      const moss = (g, x0, x1, y, z0, z1, few = 0.35) => g.box(x0, y, z0, x1, y, z1, (x, _, z) => (hash(x >> 1, z >> 1, 5) > few ? `grass:${hash(x >> 1, z >> 1, 6) > 0.5 ? 2 : 1.5}` : null));
      return [
        ["base", null, [0, 0, 0]],
        ["body", "base", [0, 3, 0], g => {
          g.box(-5, 0, -5, 4, 7, 4, (x, y, z) => { const f = mod(Math.round((Math.atan2(z + 0.5, x + 0.5) / Math.PI + 1) * 10), 2), r = Math.hypot(x + 0.5, z + 0.5); return r < (y === 3 ? 3.7 : f ? 4.75 : 4.1) ? `${a}:${y === 7 ? 2.5 : y === 3 ? 0.5 : f ? 2 : 1.25}` : null; });
        }],
        ["head", "body", [0, 8, 0], g => {
          lump(g, -5, 0, -5, 4, 0, 4, "red:2"); g.box(-1, -1, 5, 0, 0, 5, "gold:2.5"); lump(g, -4, 1, -3, 3, 4, 3, (x, y) => `${a}:${y < 2 ? 1.5 : 2}`); g.box(-1, 1, 4, 0, 2, 4, `${a}:2.25`); for (const x of [-3, 1]) g.cut(x, 2, 3, x + 1, 3, 3).box(x, 2, 2, x + 1, 3, 2, "dark:0");
          // 柱頭の板。右の前の角は欠け、左の奥から苔が垂れる
          lump(g, -5, 5, -4, 4, 6, 4, (x, y) => `${a}:${y > 5 ? 2.75 : 1.75}`, 3); g.cut(3, 5, 3, 4, 6, 4); moss(g, -5, 1, 7, -4, 1); g.box(-6, 4, -2, -6, 6, 0, "grass:1.75").set(-6, 3, -1, "grass:1.25");
          g.box(-2, 7, -1, -2, 9, -1, "grass:1").box(-3, 10, -1, -1, 10, -1, "cream:3").box(-2, 10, -2, -2, 10, 0, "cream:3").set(-2, 11, -1, "gold:2.5");
        }],
        ["eyeL", "head", [1, 2, 2.6], (g, s) => g.set(s > 0 ? 0 : 1, 0, 0, "glow:1")],
        ["lidL", "head", [1, 2, 2.6], g => g.box(0, 0, 0, 1, 0, 0, `${a}:0.75`)],
        // 左の肩にだけ苔がつく
        ["armL", "body", [4, 5, 0], (g, s) => { rock(g, 0, -2, -2, 2, 1, 1, 1); if (s > 0) moss(g, 0, 2, 2, -2, 1, 0.3); }],
        ["fistL", "armL", [1, -3, 0], g => { rock(g, -1, -5, -2, 2, 0, 2, 4, 2); g.box(0, -5, 3, 1, -3, 3, `${b}:1.25`); }],
        ["legL", "base", [2, 3, 0], g => { rock(g, -1, -3, -2, 1, 0, 2, 7, 1.5); g.box(-1, -3, 3, 1, -3, 3, `${b}:1.75`); }],
      ];
    },
    pose(n, t, mode) {
      if (mode === "sleep") { // 手足をたたむと、ただの石の山に見える
        n.body.position.y -= 3 - S(t * 0.9) * 0.08; n.head.position.y -= 1; n.head.rotation.x = 0.16; for (const [s, i] of LR) { n["arm" + s].rotation.set(-0.35, 0, i * -0.05); n["fist" + s].rotation.x = -0.9; n["leg" + s].position.z += 3; } blink(n, true); return;
      }
      if (mode === "walk") { // 片足ずつ、体ごと傾けて踏む
        const p = t * 5.2, s = S(p); n.base.rotation.z = -s * 0.1; n.base.position.y = Math.abs(s) * 0.8; n.body.rotation.y = s * 0.16; n.head.rotation.set(0.05, -s * 0.12, s * 0.06);
        for (const [k, i] of LR) { n["leg" + k].position.y += up(s * i) * 2.2; n["leg" + k].position.z += C(p) * i * 1.8; n["arm" + k].rotation.set(-C(p) * i * 0.45, 0, i * 0.26); n["fist" + k].rotation.x = -0.25; } blink(n, false); return;
      }
      // 癖: 片腕を上げて、石のゆるみを見る
      const k = spell(t, 8, 3.6, 7.4); n.armL.rotation.set(-1.25 * k, 0, 0.3 - k * 0.35); n.fistL.rotation.set(-0.7 * k, S(t * 2.4) * 0.5 * k, 0); n.head.rotation.set(0.12 * k, 0.55 * k + S(t * 0.5) * 0.2 * (1 - k), 0.08 * k); n.armR.rotation.z = -0.3; blink(n, mod(t, 5.1) < 0.16);
    },
  },
};

// kind は cat・dog と KINDS の名前、coat は [主な色, 差し色] の素材の名前。足元の真ん中が原点で、浮く高さは中で決める。
// .tick(t, walk) で動かす。walk は false（待機）・true（移動）・"sleep"（眠る）
export function creature(kind = "cat", coat) {
  const k = KINDS[kind];
  // 猫と犬には、まだ眠る姿がない。眠る間は、立ったまま待つ
  if (!k) { const o = E.pet(kind, coat), tick = o.tick; o.tick = (t, walk) => tick(t, walk === true); return o; }
  const { root, n, bones } = rig(k.parts(...(coat ?? k.coats[0])));
  if (k.light) n[k.light].add(halos([[0, -3, 0]], { size: 46, pool: 0 }));
  root.tick = (t, walk = false) => { for (const b of bones) { b.position.set(...b.at); b.rotation.set(0, 0, 0); b.scale.setScalar(1); } k.pose(n, t, walk === true ? "walk" : walk || "idle"); };
  root.traverse(o => { o.frustumCulled = false; }); root.tick(0); return root;
}

export const yards = ({ yard, post, rows, put }) => {
  // 1 匹置く。[種類, 色, x, y, z, 向き, 時間のずれ]
  const all = (g, list, mode) => list.forEach(([k, c, x, y, z, ry, off = 0]) => { const o = put(g, creature(k, c), x, y, z, ry); g.ticks.push(t => o.tick(t + off, mode)); });
  // 住人と、斜め後ろに付く 1 匹。歩きは、その場の足踏み
  const pair = (g, spec, kind, x, z, ry, i, far = 21) => {
    const a = build(spec), o = creature(kind), s = ry > 0 ? -11 : 11; put(g, a.root, x, 0, z, ry); put(g, o, x - S(ry) * far + C(ry) * s, 0, z - C(ry) * far - S(ry) * s, ry);
    g.ticks.push(t => { pose(a, "walk", t, i); o.tick(t + i * 0.37, true); });
  };
  return {
    animals: ["ペット", () => yard(rows("p", 7, 4), g => {
      place(g, crate(13, "sea:2"), -9, 0, -24, 0.1); place(g, barrel(), 32, 0, -20);
      all(g, [["cat", ["dark", "cream"], -31, 0, 20, 0.6], ["rabbit", undefined, -11, 0, 4, 0.35], ["rabbit", ["slate", "cream"], 4, 0, 24, -0.5, 4.6], ["owl", undefined, -2, 14, -17, 0.1], ["turtle", undefined, 28, 0, 16, -0.75, 3.4], ["parrot", undefined, 32, 16, -19, -0.35], ["parrot", ["cream", "gold"], 53, 0, 2, -0.8, 3]]);
    }, { wide: 126, tall: 66, ty: 17, el: 0.3, people: [[-50, -16, 0.45]] })],
    familiars: ["使い魔", () => yard(rows("p", 7, 4), g => {
      post(g, -24, -30);
      all(g, [["golem", undefined, -34, 0, 12, 0.45], ["dragon", undefined, -2, 0, 20, -0.35, 3], ["jelly", undefined, 24, 0, 2, -0.2], ["fairy", undefined, 2, 0, -16, 0.1]]);
    }, { wide: 126, tall: 82, ty: 25, el: 0.28, people: [null, [48, -14, -0.45]] })],
    walk: ["連れて歩く", () => yard(["ggggggggg", ...rows("p", 9, 5), "ggggggggg"], g => {
      const [hand, sea, smith, trade] = CAST;
      [[trade, "rabbit", -40], [smith, "dragon", 14], [{ ...hand, species: "elf", skin: "olive", hair: "tail", hairColor: "chestnut", hat: "straw", beard: "none", dye: "green" }, "golem", 68]].forEach(([c, k, x], i) => pair(g, c, k, x, 36, 1.15, i));
      [[hand, "parrot", -72], [sea, "jelly", -16], [{ ...trade, species: "human", skin: "umber", hair: "curly", hairColor: "ink", dye: "plum" }, "fairy", 40]].forEach(([c, k, x], i) => pair(g, c, k, x, -30, -1.15, i + 3, 25));
    }, { wide: 190, tall: 100, ty: 20, el: 0.42 })],
    asleep: ["夜の町のペット", () => yard(rows("p", 7, 5), g => {
      put(g, solidify(house({ w: 72, d: 36, floors: 2, mat: "ochre", shut: "sea", seed: 6 })), -8, 0, -56); post(g, 4, -18);
      place(g, crate(13, "red:2"), 27, 0, -30, 0.08); place(g, barrel(), 60, 0, -24); place(g, crate(13, "gold:2"), -62, 0, -32, 0.1);
      all(g, [["dragon", undefined, 20, 0, 14, -0.35], ["rabbit", undefined, -10, 0, 8, 0.4], ["turtle", undefined, -32, 0, 22, 0.8], ["golem", undefined, -32, 0, -8, 0.4], ["jelly", undefined, 46, 0, 8, -0.3], ["fairy", undefined, 35, 14, -22, -0.15], ["parrot", undefined, 60, 16, -23, -0.6], ["owl", undefined, -55, 14, -25, 0.4]], "sleep");
    }, { wide: 142, tall: 80, ty: 22, el: 0.34 })],
  };
};
