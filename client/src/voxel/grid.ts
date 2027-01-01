import { MATERIAL_RAMPS, type Ramp } from "@nutmeg/shared";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";

// 町と部屋の、動かない物のためのボクセルの格子。寸法を先に決めて塗り、solidify で、見える面だけの three.js の形にする。
// 見本（docs/design/voxel/src/grid.js）を写したもの。1 ボクセル = three.js の 1、1 マス = 23 ボクセル。
// 色は "素材:段"（段 0 = 暗い … 3 = 明るい）。段は 2.5 のような中間も使え、隣の段と混ぜる。素材は design-tokens.ts の MATERIAL_RAMPS。
// 素材 "glow" は光を受けず自分で光る。素材 "pane" は窓。昼は空を映す硝子で、日が落ちると中の灯りで光る（明るさは lamps で変える）。

// 色の名前。null・undefined・"" は「塗らない」（前に塗った色が残る）。
export type Paint = string | null | undefined;
export type PaintAt = (x: number, y: number, z: number) => Paint;
type Three = readonly [number, number, number];

// 場所から決まる、0 以上 1 未満の数。同じ場所はいつも同じ数になるので、組み立て直しても模様は変わらない。
export function hash(a: number, b = 0, c = 0): number {
  let h = Math.imul(a + 1013, 374761393) ^ Math.imul(b + 2027, 668265263) ^ Math.imul(c + 3041, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// 段を 0.25 刻みにそろえる。色の種類が増えすぎると、面をまとめられなくなるため。
export const q = (n: number): number => Math.round(n * 4) / 4;
// 負の数でも 0 以上になる余り。
export const mod = (a: number, n: number): number => ((a % n) + n) % n;

export class Grid {
  readonly min: Three;
  readonly size: Three;
  // マスごとの色の番号（names の添字）。0 は空き。並びは (y * 奥行き + z) * 幅 + x。
  readonly data: Uint16Array;
  readonly names: (string | null)[] = [null];
  private readonly ids = new Map<string, number>();

  // 両端を含む範囲。
  constructor(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.min = [x0, y0, z0];
    this.size = [x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1];
    this.data = new Uint16Array(this.size[0] * this.size[1] * this.size[2]);
  }
  at(x: number, y: number, z: number): number {
    const [w, h, d] = this.size;
    const a = x - this.min[0], b = y - this.min[1], c = z - this.min[2];
    return a < 0 || b < 0 || c < 0 || a >= w || b >= h || c >= d ? -1 : (b * d + c) * w + a;
  }
  get(x: number, y: number, z: number): number {
    const i = this.at(x, y, z);
    return i < 0 ? 0 : (this.data[i] ?? 0);
  }
  // 範囲の外は何もしない。
  set(x: number, y: number, z: number, name: Paint): this {
    const i = this.at(x, y, z);
    if (i < 0 || !name) return this;
    let id = this.ids.get(name);
    if (id === undefined) {
      id = this.names.length;
      this.names.push(name);
      this.ids.set(name, id);
    }
    this.data[i] = id;
    return this;
  }
  del(x: number, y: number, z: number): this {
    const i = this.at(x, y, z);
    if (i >= 0) this.data[i] = 0;
    return this;
  }
  // 両端を含む箱を塗る。
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Paint | PaintAt): this {
    const f = typeof c === "function" ? c : () => c;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, f(x, y, z));
    return this;
  }
  // 両端を含む箱を削る。when を渡すと、true を返したところだけ。
  cut(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, when: (x: number, y: number, z: number) => boolean = () => true): this {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (when(x, y, z)) this.del(x, y, z);
    return this;
  }
}

const RAMPS: Readonly<Record<string, Ramp>> = MATERIAL_RAMPS;
// "素材:段" の色。毎回新しい Color を返すので、受け取った側で書き換えてもほかに響かない。
export function color(name: string): Color {
  const [material = "", stage, ...rest] = name.split(":");
  const ramp = RAMPS[material], level = Math.max(0, Math.min(3, Number(stage || NaN)));
  if (ramp === undefined || Number.isNaN(level) || rest.length > 0) throw new Error(`ボクセルの色の名前が "素材:段" でない: ${name}`);
  const i = Math.min(2, Math.floor(level));
  return new Color(ramp[i]).lerp(new Color(ramp[i + 1]), level - i);
}

// 塗り方の種類。種類ごとに 1 つの Mesh にする。
const KINDS = ["solid", "glow", "pane"] as const;
type Kind = (typeof KINDS)[number];
const kindOf = (name: string): Kind => (name.startsWith("glow") ? "glow" : name.startsWith("pane") ? "pane" : "solid");

// 塗り方の種類ごとの材質。窓の明るさ（lamps）は材質が持つので、町と部屋は別々に作り、混ざらないようにする。
export type VoxelMaterials = {
  readonly solid: MeshLambertMaterial;
  readonly glow: MeshBasicMaterial;
  readonly pane: MeshLambertMaterial;
};
export function createMaterials(): VoxelMaterials {
  return {
    solid: new MeshLambertMaterial({ vertexColors: true }),
    glow: new MeshBasicMaterial({ vertexColors: true }),
    // 窓の灯りの色。見本の #ffb257 は design-tokens にないので、いちばん近い灯りの素材の色を使う。
    // 名前は、半透明にした写し（town3d-world/veil.ts）にも引き継がれる。灯りの明るさを替えるときに、写しを見つけるのに使う。
    pane: new MeshLambertMaterial({ name: "pane", vertexColors: true, emissive: color("glow:0.75"), emissiveIntensity: 0 }),
  };
}
// 窓の灯りの明るさ。DAYLIGHT の pane を渡す。
export function lamps(materials: VoxelMaterials, brightness: number): void {
  materials.pane.emissiveIntensity = brightness;
}

type Axis = 0 | 1 | 2;
// 面の向き 6 つ: 面に垂直な軸、向き、面の横の軸 u、縦の軸 v。
const FACES: readonly (readonly [Axis, 1 | -1, Axis, Axis])[] = [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]];
// 角の陰の濃さ。まわりをふさぐボクセルが多いほど暗い（0 がいちばん暗い）。
const AO = [0.5, 0.7, 0.86, 1] as const;
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

type Occupancy = {
  // 外側に 1 マスの空きを足した、ボクセルの有無の表。隣を添字の足し算だけで調べる。
  readonly full: Uint8Array;
  // 種類ごとに、その種類がある断面（軸ごと）。空の断面を飛ばすため。
  readonly has: Readonly<Record<Kind, readonly [Uint8Array, Uint8Array, Uint8Array]>>;
  // 色の番号ごとの種類。
  readonly kinds: readonly (Kind | null)[];
};
function occupancy({ size: [w, h, d], data, names }: Grid): Occupancy {
  const PW = w + 2, PD = d + 2;
  const full = new Uint8Array(PW * PD * (h + 2)), kinds = names.map(name => (name === null ? null : kindOf(name)));
  const slices = () => [new Uint8Array(w), new Uint8Array(h), new Uint8Array(d)] as const;
  const has = { solid: slices(), glow: slices(), pane: slices() };
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const kind = kinds[data[(y * d + z) * w + x]!];
    if (!kind) continue;
    full[((y + 1) * PD + z + 1) * PW + x + 1] = 1;
    const a = has[kind];
    a[0][x] = a[1][y] = a[2][z] = 1;
  }
  return { full, has, kinds };
}

// 回転前の 1 ボクセルの面の始点と法線から、描かない面を決める。
export type Cull = (x: number, z: number, nx: number, ny: number, nz: number, y: number) => boolean;

// 1 つの種類の、見える面だけの形。同じ色と陰の面は 1 枚の四角にまとめる。その種類がなければ null。
function geometry(grid: Grid, kind: Kind, { full, has: slices, kinds }: Occupancy, cull: Cull | undefined, share: boolean, flat: boolean, bottom: boolean): BufferGeometry | null {
  const { size, min, data, names } = grid, has = slices[kind], glow = kind !== "solid";
  if (!has[1].includes(1)) return null;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const colors = names.map(name => (name !== null && kindOf(name) === kind ? color(name) : null));
  const [w0, , d0] = size, PW = w0 + 2, PD = d0 + 2;
  const step = [1, PW * PD, PW] as const, own = [1, w0 * d0, w0] as const, origin = PW * PD + PW + 1;
  const ao = (a: number, b: number, c: number) => (a && b ? 0 : 3 - a - b - c);
  for (const [ax, dir, u, v] of FACES) {
    const U = size[u], V = size[v], mask = new Int32Array(U * V), pu = step[u], pv = step[v];
    // 闘技場では同じ断面で場所・素材・陰が等しい頂点を共有する。
    const shared = share ? new Map<number, number>() : undefined;
    for (let s = 0; s < size[ax]; s++) {
      shared?.clear();
      if (!has[ax][s] || (ax === 1 && dir < 0 && s === 0 && !bottom)) continue; // 地面に着く底は描かない
      // 断面ごとに、見える面の色と 4 つの角の陰を並べる
      let any = false;
      for (let j = 0; j < V; j++) {
        if (!has[v][j]) { mask.fill(0, j * U, (j + 1) * U); continue; }
        const row = s * own[ax] + j * own[v], neighbor = origin + (s + dir) * step[ax] + j * pv;
        for (let i = 0; i < U; i++) {
          const id = data[row + i * own[u]]!, k = j * U + i;
          mask[k] = 0;
          if (!id || kinds[id] !== kind) continue;
          const p = neighbor + i * pu;
          if (full[p]) continue;
          // 面を伸ばす前に、継ぎ目に当たる分だけ除く。
          if (cull) {
            const edge = s + (dir > 0 ? 1 : 0);
            const x = ax === 0 ? edge : u === 0 ? i : j, z = ax === 2 ? edge : u === 2 ? i : j;
            const y = ax === 1 ? edge : u === 1 ? i : j;
            if (cull(x + min[0], z + min[2], ax === 0 ? dir : 0, ax === 1 ? dir : 0, ax === 2 ? dir : 0, y + min[1])) continue;
          }
          any = true;
          if (glow || flat) { mask[k] = (id << 8) | 255; continue; }
          const E = full[p + pu]!, W = full[p - pu]!, N = full[p + pv]!, S = full[p - pv]!;
          mask[k] = (id << 8) | ao(W, S, full[p - pu - pv]!) | (ao(E, S, full[p + pu - pv]!) << 2) | (ao(E, N, full[p + pu + pv]!) << 4) | (ao(W, N, full[p - pu + pv]!) << 6);
        }
      }
      if (!any) continue;
      for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) {
        const m = mask[j * U + i]!;
        if (!m) continue;
        // 陰が同じ向きにそろっている間だけ、横と縦に伸ばす
        const a = [m & 3, (m >> 2) & 3, (m >> 4) & 3, (m >> 6) & 3] as const;
        let w = 1, h = 1;
        if (a[0] === a[1] && a[3] === a[2]) while (i + w < U && mask[j * U + i + w] === m) w++;
        if (a[0] === a[3] && a[1] === a[2]) {
          grow: while (j + h < V) {
            for (let k = 0; k < w; k++) if (mask[(j + h) * U + i + k] !== m) break grow;
            h++;
          }
        }
        for (let y = 0; y < h; y++) mask.fill(0, (j + y) * U + i, (j + y) * U + i + w);
        const corners = [0, 0, 0, 0] as [number, number, number, number], c = colors[m >> 8]!;
        CORNERS.forEach(([x, y], k) => {
          const p: [number, number, number] = [0, 0, 0], n: [number, number, number] = [0, 0, 0];
          p[ax] = s + (dir > 0 ? 1 : 0);
          p[u] = i + x * w;
          p[v] = j + y * h;
          if (shared) {
            const key = (((m >> 8) * 4 + a[k]!) * (V + 1) + p[v]) * (U + 1) + p[u];
            const found = shared.get(key);
            if (found !== undefined) { corners[k] = found; return; }
            shared.set(key, pos.length / 3);
          }
          corners[k] = pos.length / 3;
          n[ax] = dir;
          pos.push(p[0] + min[0], p[1] + min[1], p[2] + min[2]);
          nor.push(...n);
          // 陰は黒でなく、青紫へ寄せる
          const o = glow ? 1 : AO[a[k]! as 0 | 1 | 2 | 3];
          col.push(c.r * o, c.g * (o * 0.98 + 0.02 * o * o), c.b * (o + (1 - o) * 0.22));
        });
        // 四角を 2 つの三角に分ける向き。陰がなめらかにつながる方を選ぶ
        const [a0, a1, a2, a3] = corners;
        if (a[0] + a[2] > a[1] + a[3]) idx.push(a0, a1, a2, a0, a2, a3);
        else idx.push(a1, a2, a3, a1, a3, a0);
      }
    }
  }
  if (!idx.length) return null;
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// 置ける形。faces は、まとめたあとの四角の数（三角形はこの 2 倍）。
export type VoxelGroup = Group & { faces: number };

// 格子 1 つを、置ける形にする。中身は、塗り方の種類ごとに 1 つの Mesh（多くて 3 つ）。
// flat なら、角の陰だけが違う同じ色の面もつなげる。
// bottomAbove は格子内での床などの高さ。自分の目線で、これより高い底を描く。
export function solidify(grid: Grid, materials: VoxelMaterials, cull?: Cull, share = cull !== undefined, { flat = false, bottomAbove = Infinity } = {}): VoxelGroup {
  const out: VoxelGroup = Object.assign(new Group(), { faces: 0 });
  const filled = occupancy(grid);
  for (const kind of KINDS) {
    const geo = geometry(grid, kind, filled, cull, share, flat, grid.min[1] > bottomAbove);
    if (!geo) continue;
    const mesh = new Mesh(geo, materials[kind]);
    mesh.castShadow = mesh.receiveShadow = kind === "solid";
    out.faces += geo.index!.count / 6;
    out.add(mesh);
  }
  return out;
}

// 置く場所。[x, y, z, 向き（ラジアン）, 大きさ（倍）]
export type Placement = readonly [x: number, y: number, z: number, turn?: number, scale?: number];

// 同じ物をたくさん置く。group は solidify で作った形。描く回数は、置いた数によらない。
export function many(group: Group & { faces?: number }, at: readonly Placement[]): VoxelGroup {
  const out: VoxelGroup = Object.assign(new Group(), { faces: (group.faces ?? 0) * at.length });
  const m = new Matrix4(), r = new Quaternion(), up = new Vector3(0, 1, 0);
  for (const mesh of group.children) {
    if (!(mesh instanceof Mesh)) throw new Error("many に渡せるのは、solidify で作った形だけ");
    const i = new InstancedMesh(mesh.geometry, mesh.material, at.length);
    at.forEach(([x, y, z, turn = 0, scale = 1], k) => i.setMatrixAt(k, m.compose(new Vector3(x, y, z), r.setFromAxisAngle(up, turn), new Vector3(scale, scale, scale))));
    i.castShadow = mesh.castShadow;
    i.receiveShadow = mesh.receiveShadow;
    i.frustumCulled = false;
    out.add(i);
  }
  return out;
}
