// 部品を three.js の階層に組み、隣のマスから計算した遮蔽を頂点色に焼き込む。
import * as THREE from "three";
import { baseBody, head, HAIR, SPECIES, JOINTS, PARENT } from "./body.js";
import { OUTFITS, HATS, MAIN } from "./outfits.js";
import { RAMPS, SKINS, HAIRS } from "./palette.js";

const FACES = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];
const AO = [0.5, 0.7, 0.86, 1];

export function mesh(vox, color) {
  const pos = [], nor = [], col = [], idx = [];
  const solid = (a, b, c) => vox.cells.has(`${a},${b},${c}`);
  for (const [key, name] of vox.cells) {
    const p = key.split(",").map(Number), c = color(name);
    for (const { n, u, v } of FACES) {
      const q = p.map((a, i) => a + n[i]);
      if (solid(...q)) continue;
      const base = pos.length / 3, ao = [];
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const s = i * 2 - 1, t = j * 2 - 1;
        const A = solid(...q.map((a, k) => a + u[k] * s)), B = solid(...q.map((a, k) => a + v[k] * t));
        const C = solid(...q.map((a, k) => a + u[k] * s + v[k] * t));
        const o = /^(white|iris)/.test(name) ? 1 : AO[A && B ? 0 : 3 - A - B - C];
        ao.push(o);
        for (let k = 0; k < 3; k++) pos.push(p[k] + (n[k] > 0 ? 1 : 0) + u[k] * i + v[k] * j);
        nor.push(...n);
        // 影は黒でなく、青紫へ寄せる
        col.push(c.r * o, c.g * (o * 0.98 + 0.02 * o * o), c.b * (o + (1 - o) * 0.22));
      }
      if (ao[0] + ao[2] > ao[1] + ao[3]) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// 右腕は左腕の鏡写し。内側の余白を左右でそろえる。
function mirror(v) {
  const o = { cells: new Map() };
  for (const [k, c] of v.cells) { const [x, y, z] = k.split(","); o.cells.set(`${-1 - x},${y},${z}`, c); }
  return o;
}

export const material = new THREE.MeshLambertMaterial({ vertexColors: true });

export function build(spec) {
  const p = baseBody();
  head(p, { beard: spec.beard, eyes: spec.eyes });
  HAIR[spec.hair](p.head);
  // wear と cover は、選べる一覧にない衣装とかぶり物（役目のある人。npc.js）
  (spec.wear ?? OUTFITS[spec.outfit])(p);
  (spec.cover ?? HATS[spec.hat])(p.head);
  SPECIES[spec.species](p);

  // かぶり物の色は染めない。染めるのは、衣装の主な布だけ
  if (spec.dye && spec.dye !== MAIN[spec.outfit]) for (const [n, v] of Object.entries(p)) if (n !== "head") for (const [k, c] of v.cells) if (c.startsWith(MAIN[spec.outfit] + ":")) v.cells.set(k, "dye:" + c.split(":")[1]);
  const ramps = { ...RAMPS, skin: SKINS[spec.skin], hair: HAIRS[spec.hairColor], dye: RAMPS[spec.dye] };
  const skin = ramps.skin.map(h => new THREE.Color(h));
  const iris = l => new THREE.Color(RAMPS[spec.eye][l]);
  const cache = new Map([
    ["white:0", new THREE.Color("#f6f0e2")], ["iris:0", iris(0).lerp(iris(1), 0.5)], ["iris:1", iris(2)],
    ["blush:0", skin[2].clone().lerp(new THREE.Color("#c25547"), 0.32)],
    ["mouth:0", skin[0].clone().lerp(new THREE.Color("#7d3038"), 0.45)],
    ["lash:0", skin[0].clone().lerp(new THREE.Color("#1e1c2a"), 0.6)],
    ["inner:0", skin[2].clone().lerp(new THREE.Color("#d972a6"), 0.22)],
  ]);
  const color = name => {
    if (!cache.has(name)) { const [m, l] = name.split(":"); cache.set(name, new THREE.Color(ramps[m][l])); }
    return cache.get(name);
  };

  const root = new THREE.Group(), nodes = {};
  const node = n => {
    if (nodes[n]) return nodes[n];
    const g = (nodes[n] = new THREE.Group());
    g.position.set(...(JOINTS[n] ?? [0, 0, 0]));
    (PARENT[n] ? node(PARENT[n]) : root).add(g);
    return g;
  };
  let faces = 0;
  node("hips");
  for (const n of Object.keys(JOINTS)) node(n);
  for (const [n, raw] of Object.entries(p)) {
    const vox = /^(arm|fore)R$/.test(n) ? mirror(raw) : raw;
    const m = new THREE.Mesh(mesh(vox, color), material);
    m.castShadow = m.receiveShadow = true;
    // 腰や腕は体の中心軸に半マスずれるので、奇数幅の奥行きだけ半マス戻す
    m.position.z = n === "torso" || n === "head" || n === "lids" ? -0.5 : 0;
    if (n === "lids") m.position.z = -0.44;
    if (n.startsWith("ear")) m.position.z = -0.5;
    // 関節で重なる袖や裾の面が、同じ平面に並んでちらつくのを避ける
    if (/^(fore|shin)/.test(n)) m.scale.setScalar(0.975);
    if (spec.species === "cat" && ["cap", "straw"].includes(spec.hat) && n.startsWith("ear")) m.position.y = 2;
    faces += m.geometry.index.count / 6;
    node(n).add(m);
  }
  nodes.lids.visible = false;
  return { root, nodes, spec, faces };
}
