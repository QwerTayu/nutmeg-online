// 町の大きな物のための、寸法を先に決めるボクセルの格子。同じ色と陰の面は 1 枚に結合する。
// 色は "素材:段"。段は 2.5 のような中間も使え、隣の段と混ぜる。素材 "glow" は光を受けず自分で光る。
// 素材 "pane" は窓。昼は空を映す硝子で、日が落ちると中の灯りで光る（明るさは lamps() で変える）。
import * as THREE from "three";
import { RAMPS } from "./palette.js";

export const hash = (a, b = 0, c = 0) => {
  let h = Math.imul(a + 1013, 374761393) ^ Math.imul(b + 2027, 668265263) ^ Math.imul(c + 3041, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export class Grid {
  constructor(x0, y0, z0, x1, y1, z1) {
    this.min = [x0, y0, z0]; this.size = [x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1];
    this.data = new Uint16Array(this.size[0] * this.size[1] * this.size[2]);
    this.names = [null]; this.ids = new Map();
  }
  at(x, y, z) {
    const [w, h, d] = this.size, a = x - this.min[0], b = y - this.min[1], c = z - this.min[2];
    return a < 0 || b < 0 || c < 0 || a >= w || b >= h || c >= d ? -1 : (b * d + c) * w + a;
  }
  get(x, y, z) { const i = this.at(x, y, z); return i < 0 ? 0 : this.data[i]; }
  set(x, y, z, name) {
    const i = this.at(x, y, z);
    if (i < 0 || !name) return this;
    let id = this.ids.get(name);
    if (!id) { id = this.names.length; this.names.push(name); this.ids.set(name, id); }
    this.data[i] = id; return this;
  }
  del(x, y, z) { const i = this.at(x, y, z); if (i >= 0) this.data[i] = 0; return this; }
  box(x0, y0, z0, x1, y1, z1, c) {
    const f = typeof c === "function" ? c : () => c;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, f(x, y, z));
    return this;
  }
  cut(x0, y0, z0, x1, y1, z1, when = () => true) {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (when(x, y, z)) this.del(x, y, z);
    return this;
  }
}

const tint = new Map();
export function color(name) {
  if (!tint.has(name)) {
    const [m, s] = name.split(":"), ramp = RAMPS[m], l = Math.max(0, Math.min(3, Number(s))), i = Math.min(2, Math.floor(l));
    tint.set(name, new THREE.Color(ramp[i]).lerp(new THREE.Color(ramp[i + 1]), l - i));
  }
  return tint.get(name);
}

const FACES = [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]]; // 軸, 向き, u, v
const AO = [0.5, 0.7, 0.86, 1];
// 陰の付いた頂点の色を書く。影は黒でなく、青紫へ寄せる
export const shade = (a, i, c, ao) => { const o = AO[ao]; a[i] = c.r * o; a[i + 1] = c.g * (o * 0.98 + 0.02 * o * o); a[i + 2] = c.b * (o + (1 - o) * 0.22); };

const KINDS = ["", "glow", "pane"];
const kindOf = n => (n.startsWith("glow") ? 1 : n.startsWith("pane") ? 2 : 0);
function geometry(grid, kind) {
  if (kind && !grid.names.some(n => n && kindOf(n) === kind)) return null;
  const glow = kind > 0;
  const pos = [], nor = [], col = [], idx = [], { size, min, data, names } = grid;
  const lit = names.map(n => (n ? kindOf(n) : -1)), green = names.map(n => (n?.startsWith("grass") ? Number(n.split(":")[1]) : -1)), leaf = [];
  // 外側に 1 マスの空きを足した有無の表。隣を添字の足し算だけで調べる
  const [w0, h0, d0] = size, PW = w0 + 2, PD = d0 + 2, step = [1, PW * PD, PW], own = [1, w0 * d0, w0];
  // 種類ごとに、その種類がある断面だけを覚えておき、空の断面は飛ばす
  if (!grid.full) {
    const f = (grid.full = new Uint8Array(PW * PD * (h0 + 2))), at = (grid.at3 = KINDS.map(() => size.map(n => new Uint8Array(n))));
    for (let y = 0; y < h0; y++) for (let z = 0; z < d0; z++) for (let x = 0; x < w0; x++) { const id = data[(y * d0 + z) * w0 + x]; if (!id) continue; f[((y + 1) * PD + z + 1) * PW + x + 1] = 1; const a = at[lit[id]]; a[0][x] = a[1][y] = a[2][z] = 1; }
  }
  const full = grid.full, has = grid.at3[kind];
  const origin = PW * PD + PW + 1, ao = (a, b, c) => (a && b ? 0 : 3 - a - b - c);
  for (const [ax, dir, u, v] of FACES) {
    const U = size[u], V = size[v], mask = new Int32Array(U * V), pu = step[u], pv = step[v];
    for (let s = 0; s < size[ax]; s++) {
      if (!has[ax][s] || (ax === 1 && dir < 0 && s === 0)) continue; // 地面に着く底は描かない
      let any = false;
      for (let j = 0; j < V; j++) if (!has[v][j]) mask.fill(0, j * U, (j + 1) * U); else for (let i = 0; i < U; i++) {
        const id = data[s * own[ax] + i * own[u] + j * own[v]], k = j * U + i;
        mask[k] = 0;
        if (!id || lit[id] !== kind) continue;
        const p = origin + (s + dir) * step[ax] + i * pu + j * pv;
        if (full[p]) continue;
        const E = full[p + pu], W = full[p - pu], N = full[p + pv], S = full[p - pv];
        mask[k] = glow ? (id << 8) | 255 : (id << 8) | ao(W, S, full[p - pu - pv]) | (ao(E, S, full[p + pu - pv]) << 2) | (ao(E, N, full[p + pu + pv]) << 4) | (ao(W, N, full[p - pu + pv]) << 6);
        any = true;
      }
      if (!any) continue;
      for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
        const m = mask[j * U + i];
        if (!m) continue;
        const a = [m & 3, (m >> 2) & 3, (m >> 4) & 3, (m >> 6) & 3];
        let w = 1, h = 1;
        if (a[0] === a[1] && a[3] === a[2]) while (i + w < U && mask[j * U + i + w] === m) w++;
        if (a[0] === a[3] && a[1] === a[2]) grow: while (j + h < V) { for (let k = 0; k < w; k++) if (mask[(j + h) * U + i + k] !== m) break grow; h++; }
        for (let y = 0; y < h; y++) mask.fill(0, (j + y) * U + i, (j + y) * U + i + w);
        const base = pos.length / 3, c = color(names[m >> 8]);
        if (green[m >> 8] >= 0) leaf.push([base, green[m >> 8], m & 255]);
        [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([x, y], k) => {
          const p = [0, 0, 0]; p[ax] = s + (dir > 0 ? 1 : 0); p[u] = i + x * w; p[v] = j + y * h;
          pos.push(p[0] + min[0], p[1] + min[1], p[2] + min[2]);
          const n = [0, 0, 0]; n[ax] = dir; nor.push(...n);
          const o = glow ? 1 : AO[a[k]];
          col.push(c.r * o, c.g * (o * 0.98 + 0.02 * o * o), c.b * (o + (1 - o) * 0.22));
        });
        if (a[0] + a[2] > a[1] + a[3]) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
      }
    }
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  if (leaf.length) g.userData.leaf = leaf;
  return g;
}
// 草の色の面（grass）だけを塗り直す。f(段, x, y, z) が色の名前を返す。f を渡さなければ、元の色へ戻す
export function dye(geo, f) {
  const l = geo.userData.leaf, a = geo.attributes.color, p = geo.attributes.position.array;
  if (!l) return geo;
  const was = (geo.userData.was ??= l.map(([b]) => a.array.slice(b * 3, b * 3 + 12)));
  l.forEach(([b, level, ao], i) => {
    if (!f) return a.array.set(was[i], b * 3);
    const c = color(f(level, p[b * 3], p[b * 3 + 1], p[b * 3 + 2])); for (let k = 0; k < 4; k++) shade(a.array, (b + k) * 3, c, (ao >> (k * 2)) & 3);
  });
  a.needsUpdate = true; return geo;
}
// 形を共有し、色だけを別に持つ写し。同じ物を何本も置く木に使う
export function twin(geo) {
  const g = new THREE.BufferGeometry(); g.setIndex(geo.index); for (const k of ["position", "normal"]) g.setAttribute(k, geo.attributes[k]);
  g.setAttribute("color", geo.attributes.color.clone()); g.userData.leaf = geo.userData.leaf; return g;
}

const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
const basic = new THREE.MeshBasicMaterial({ vertexColors: true });
const pane = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#ffb257", emissiveIntensity: 0 });
const MATERIALS = [lambert, basic, pane];
export const lamps = v => { pane.emissiveIntensity = v; };

// 格子 1 つを、置ける形にする。faces は結合したあとの四角形の数。
export function solidify(grid) {
  const g = new THREE.Group();
  g.faces = 0;
  for (const kind of KINDS.keys()) {
    const geo = geometry(grid, kind);
    if (!geo) continue;
    const m = new THREE.Mesh(geo, MATERIALS[kind]);
    m.castShadow = m.receiveShadow = kind === 0;
    g.faces += geo.index.count / 6; g.add(m);
  }
  grid.full = grid.at3 = null; g.userData.warm = grid.warm;
  return g;
}

// 同じ物をたくさん置く。at は [x, y, z, 向き, 大きさ] の並び。描く回数は、置いた数によらない
export function many(group, at) {
  const out = new THREE.Group(), m = new THREE.Matrix4(), r = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  out.faces = (group.faces ?? 0) * at.length;
  for (const c of group.children) {
    const i = new THREE.InstancedMesh(c.geometry, c.material, at.length);
    at.forEach(([x, y, z, ry = 0, s = 1], k) => i.setMatrixAt(k, m.compose(new THREE.Vector3(x, y, z), r.setFromAxisAngle(up, ry), new THREE.Vector3(s, s, s))));
    i.castShadow = c.castShadow; i.receiveShadow = c.receiveShadow; i.frustumCulled = false; out.add(i);
  }
  return out;
}
