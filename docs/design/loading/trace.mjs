// 町のボクセルの格子を、夜の光（docs/design/tokens.json の daylight.night）で描く、小さな光線追跡。draw.mjs から使う。
// 色は、町の画面（three.js の MeshLambertMaterial）と同じ式で決める。半球の光・主の光・縁の光、角の陰、窓の灯り、霧。
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

// 町の作り方（town-forms.ts を、draw.mjs がまとめたもの）。
export const T = await import(process.env.TOWN_FORMS);

// 色は [赤, 緑, 青] の 0〜1 で、足したり掛けたりできるように、光の強さ（リニア）で持つ。
export const toLinear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
export function toScreen(value) {
  const v = Math.max(0, Math.min(1, value));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
}
export function linear(hex) {
  const { r, g, b } = T.color("cream:0").set(hex);
  return [r, g, b];
}
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp = (value) => Math.max(0, Math.min(1, value));

// 素材の種類。1 は光る物、2 は灯りのともった窓。
const kindOf = (name) => (name.startsWith("glow") ? 1 : name.startsWith("pane") ? 2 : 0);
const shapes = new Map();
// 格子 1 つの、色と種類の表。tint は、素材の名前ごとの、代わりの 4 段の色。
function shapeOf(grid, tint) {
  if (shapes.has(grid) && tint === undefined) return shapes.get(grid);
  const colors = grid.names.map((name) => {
    if (name === null) return null;
    const [material, step] = name.split(":"), ramp = tint?.[material];
    if (ramp === undefined) {
      const { r, g, b } = T.color(name);
      return [r, g, b];
    }
    const level = Math.max(0, Math.min(3, Number(step))), i = Math.min(2, Math.floor(level));
    return mix(linear(ramp[i]), linear(ramp[i + 1]), level - i);
  });
  const shape = { min: grid.min, size: grid.size, data: grid.data, colors, kinds: grid.names.map((name) => (name === null ? 0 : kindOf(name))) };
  shapes.set(grid, shape);
  return shape;
}

// 格子を並べた町。光線がいちばん手前の面に当たるところを探す。
export class World {
  items = [];

  // turn は y のまわりの向き（ラジアン）、scale は大きさ。
  add(grid, [x, y, z, turn = 0, scale = 1], tint) {
    const shape = shapeOf(grid, tint), c = Math.cos(turn), n = Math.sin(turn);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const a of [0, 1]) for (const b of [0, 1]) for (const d of [0, 1]) {
      const p = [a, b, d].map((side, k) => (shape.min[k] + side * shape.size[k]) * scale);
      const q = [p[0] * c + p[2] * n + x, p[1] + y, -p[0] * n + p[2] * c + z];
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], q[k]);
        hi[k] = Math.max(hi[k], q[k]);
      }
    }
    this.items.push({ shape, x, y, z, c, n, scale, lo, hi });
    return this;
  }

  // 全部置いたあとに呼ぶ。箱を 2 つずつに分けた木を作り、光線の通らない箱を読み飛ばせるようにする。
  build() {
    const make = (list) => {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const item of list) for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], item.lo[k]);
        hi[k] = Math.max(hi[k], item.hi[k]);
      }
      if (list.length <= 2) return { lo, hi, list };
      const longest = [0, 1, 2].reduce((a, b) => (hi[b] - lo[b] > hi[a] - lo[a] ? b : a));
      const sorted = list.toSorted((a, b) => a.lo[longest] + a.hi[longest] - b.lo[longest] - b.hi[longest]), half = sorted.length >> 1;
      return { lo, hi, a: make(sorted.slice(0, half)), b: make(sorted.slice(half)) };
    };
    this.root = make(this.items);
    return this;
  }

  // from から to の向きへ、far までの間でいちばん手前の面。any なら、何かに当たった時点で返す（影を調べるとき）。
  hit(from, to, far = Infinity, any = false) {
    const [ox, oy, oz] = from, ix = 1 / to[0], iy = 1 / to[1], iz = 1 / to[2];
    let best = null, nearest = far;
    const enter = ({ lo, hi }) => {
      let a = (lo[0] - ox) * ix, b = (hi[0] - ox) * ix, near = Math.min(a, b), end = Math.max(a, b);
      a = (lo[1] - oy) * iy; b = (hi[1] - oy) * iy; near = Math.max(near, Math.min(a, b)); end = Math.min(end, Math.max(a, b));
      a = (lo[2] - oz) * iz; b = (hi[2] - oz) * iz; near = Math.max(near, Math.min(a, b)); end = Math.min(end, Math.max(a, b));
      return end >= Math.max(near, 0) ? Math.max(near, 0) : Infinity;
    };
    const stack = enter(this.root) < nearest ? [this.root] : [];
    while (stack.length > 0) {
      const node = stack.pop();
      if (node.list !== undefined) {
        for (const item of node.list) {
          if (enter(item) >= nearest) continue;
          const found = march(item, from, to, nearest);
          if (found === null) continue;
          if (any) return found;
          best = found;
          nearest = found.t;
        }
        continue;
      }
      // 近い方を先に調べる。
      const sides = [node.a, node.b].map((side) => ({ side, at: enter(side) })).sort((p, q) => q.at - p.at);
      for (const { side, at } of sides) if (at < nearest) stack.push(side);
    }
    return best;
  }
}

// 格子 1 つの中を、光線に沿って 1 升ずつ進む。
function march(item, from, to, limit) {
  const { shape: { min, size, data }, x, y, z, c, n, scale } = item, inv = 1 / scale;
  const px = from[0] - x, py = from[1] - y, pz = from[2] - z;
  const O = [(px * c - pz * n) * inv - min[0], py * inv - min[1], (px * n + pz * c) * inv - min[2]];
  const D = [(to[0] * c - to[2] * n) * inv, to[1] * inv, (to[0] * n + to[2] * c) * inv];
  let near = 0, far = limit, axis = -1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(D[k]) < 1e-12) {
      if (O[k] < 0 || O[k] >= size[k]) return null;
      continue;
    }
    const a = -O[k] / D[k], b = (size[k] - O[k]) / D[k];
    if (Math.min(a, b) > near) {
      near = Math.min(a, b);
      axis = k;
    }
    far = Math.min(far, Math.max(a, b));
  }
  if (near >= far) return null;
  const step = D.map((v) => (v > 0 ? 1 : -1)), cell = [0, 0, 0], next = [0, 0, 0], delta = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const first = k === axis ? (step[k] > 0 ? 0 : size[k] - 1) : Math.floor(O[k] + D[k] * near);
    cell[k] = Math.max(0, Math.min(size[k] - 1, first));
    delta[k] = Math.abs(1 / D[k]);
    next[k] = Math.abs(D[k]) < 1e-12 ? Infinity : (cell[k] + (step[k] > 0 ? 1 : 0) - O[k]) / D[k];
  }
  let t = near;
  for (;;) {
    const id = data[(cell[1] * size[2] + cell[2]) * size[0] + cell[0]];
    if (id !== 0 && axis >= 0) return { t, item, axis, dir: -step[axis], cell, id, at: O.map((v, k) => v + D[k] * t) };
    axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    t = next[axis];
    if (t >= far) return null;
    next[axis] += delta[axis];
    cell[axis] += step[axis];
    if (cell[axis] < 0 || cell[axis] >= size[axis]) return null;
  }
}

// 面の角の陰。client/src/voxel/grid.ts と同じ数え方で、隣の升が埋まっているほど暗くする。
const CORNER = [0.5, 0.7, 0.86, 1], ACROSS = [[1, 2], [2, 0], [0, 1]];
function shade({ item: { shape: { size, data } }, axis, dir, cell, at }) {
  const [u, v] = ACROSS[axis], front = [...cell];
  front[axis] += dir;
  const filled = (a, b) => {
    const p = [...front];
    p[u] += a;
    p[v] += b;
    return p.every((value, k) => value >= 0 && value < size[k]) && data[(p[1] * size[2] + p[2]) * size[0] + p[0]] !== 0 ? 1 : 0;
  };
  const corner = (a, b, c) => CORNER[a && b ? 0 : 3 - a - b - c];
  const E = filled(1, 0), W = filled(-1, 0), N = filled(0, 1), S = filled(0, -1), fu = clamp(at[u] - cell[u]), fv = clamp(at[v] - cell[v]);
  const south = corner(W, S, filled(-1, -1)) * (1 - fu) + corner(E, S, filled(1, -1)) * fu;
  const north = corner(W, N, filled(-1, 1)) * (1 - fu) + corner(E, N, filled(1, 1)) * fu;
  return south * (1 - fv) + north * fv;
}

const NIGHT = T.DAYLIGHT.night;
const unit = (v) => v.map((value) => value / Math.hypot(...v));
const times = (hex, power) => linear(hex).map((v) => v * power);
export const LIGHT = {
  sun: unit(NIGHT.sun), rim: unit([0.5, 0.5, -1]),
  key: times(NIGHT.keyC, NIGHT.key / Math.PI), edge: times(NIGHT.rimC, NIGHT.rim / Math.PI),
  sky: times(NIGHT.skyC, NIGHT.hemi / Math.PI), ground: times(NIGHT.gnd, NIGHT.hemi / Math.PI),
  fog: mix(linear(NIGHT.low), linear(NIGHT.mid), 0.45),
};
const PANE = (() => {
  const { r, g, b } = T.color("glow:0.75");
  return [r, g, b].map((v) => v * NIGHT.pane);
})();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// 向き normal の面の色。sunlit は、主の光が当たっていれば 1、影なら 0。
export function lambert(light, albedo, normal, sunlit) {
  const up = normal[1] * 0.5 + 0.5, key = Math.max(0, dot(normal, light.sun)) * sunlit, edge = Math.max(0, dot(normal, light.rim));
  return albedo.map((a, i) => a * (light.ground[i] + (light.sky[i] - light.ground[i]) * up + light.key[i] * key + light.edge[i] * edge));
}

// 当たった面の色 color と、灯りなら、その明るさ glow。灯りでなければ、場所 at と向き normal も返す。
export function surface(world, light, found, from, to, shadows = true) {
  const { item: { shape, c, n }, axis, dir, id, t } = found, kind = shape.kinds[id], base = shape.colors[id];
  if (kind === 1) return { color: base, glow: base, kind };
  const local = [0, 0, 0];
  local[axis] = dir;
  const normal = [local[0] * c + local[2] * n, local[1], -local[0] * n + local[2] * c];
  const at = from.map((v, k) => v + to[k] * t + normal[k] * 0.02), facing = dot(normal, light.sun) > 0;
  const sunlit = facing && !(shadows && world.hit(at, light.sun, 3000, true) !== null) ? 1 : 0;
  const dark = shade(found);
  const color = lambert(light, kind === 2 ? base : [base[0] * dark, base[1] * (dark * 0.98 + 0.02 * dark * dark), base[2] * (dark + (1 - dark) * 0.22)], normal, sunlit);
  return kind === 2 ? { color, glow: color.map((v, i) => v + PANE[i]), kind } : { color, glow: null, kind, at, normal };
}

// 透ける PNG。pixels は 1 点 4 バイト（赤・緑・青・濃さ）。
export function savePng(path, width, height, pixels) {
  const stride = width * 4, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
