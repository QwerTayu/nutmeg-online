import { EYE_HEIGHT } from "../view3d";
import type { Ramp } from "@nutmeg/shared";
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, type Vector3 } from "three";
import { type Cull, Grid, type VoxelGroup, type VoxelMaterials, color, createMaterials, solidify } from "../voxel/grid";

// ボクセルの格子から、町に置く形を作る。solidify（client/src/voxel/grid.ts）で見える面だけの形にしたあと、
// 町のカメラからは決して見えない面を捨て、頂点を小さい型に詰め直す。見た目は変わらない。
//
// 町のカメラは、水平から ELEVATION だけ見下ろし、縦の画角が FOV（view3d.ts）。見下ろす角度が画角の半分より大きいので、
// 画面のどの点へ向かう視線も必ず下を向く。だから、下を向いた面は見えない。また、面から視線を逆にたどると、上か横にしか進まない。
// 上か横に進むだけでは物の外へ出られないところの面（壁の裏、屋根の内側）も、見えない。
// 広場の掲示板だけは、押すとカメラが水平に寄って見上げるところができるので、捨てずに全部の面を残す（packShape の whole）。
// 自分の目線（client/src/eyes3d/）では、捨てた面も見える。そのときは、捨てた分だけを作って足す（packShape の rest）。
//
// 作るところ（packShape）と、three.js の部品にするところ（unpackShape）を分ける。作るのは重いので、Worker の中でする（builder.ts）。

export type PackedPart = {
  readonly kind: keyof VoxelMaterials;
  readonly position: Int16Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
  readonly normal: Int8Array<ArrayBuffer>;
  readonly color: Uint16Array<ArrayBuffer>;
  readonly index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
};
export type PackedShape = {
  // 塗り方の種類ごとの面。
  readonly parts: readonly PackedPart[];
  // 残した四角の数。三角形はこの 2 倍。
  readonly faces: number;
  readonly bulk: Bulk;
};

// 面が接する空きのうち、外から、下か横に進むだけで届くところ。1 = 見えるかもしれない。並びは Grid の data と同じ。
export function openCells({ size: [w, h, d], data }: Pick<Grid, "size" | "data">): Uint8Array {
  const open = new Uint8Array(data.length), layer = w * d;
  const stack: number[] = [];
  for (let y = h - 1; y >= 0; y--) {
    const base = y * layer;
    const reach = (i: number) => {
      if (data[i] || open[i]) return;
      open[i] = 1;
      stack.push(i);
    };
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      const i = base + z * w + x;
      if (y === h - 1 || x === 0 || z === 0 || x === w - 1 || z === d - 1 || open[i + layer]) reach(i);
    }
    while (stack.length) {
      const i = stack.pop()!, x = (i - base) % w, z = Math.floor((i - base) / w);
      if (x > 0) reach(i - 1);
      if (x < w - 1) reach(i + 1);
      if (z > 0) reach(i - w);
      if (z < d - 1) reach(i + w);
    }
  }
  return open;
}

// 面が接する空きのうち、外から、どの向きに進んでも届かないところには 0 を、届くところには 1 を入れる。並びは Grid の data と同じ。
// grounded なら、地面に置く形と見て、格子の底からは入らない。床のない建物の壁と屋根の内側は、地面にふさがれて、どこからも見えない。
export function airCells({ size: [w, h, d], data }: Pick<Grid, "size" | "data">, grounded = false): Uint8Array {
  const air = new Uint8Array(data.length), layer = w * d, stack: number[] = [];
  const reach = (i: number) => {
    if (data[i] || air[i]) return;
    air[i] = 1;
    stack.push(i);
  };
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    if (x === 0 || (y === 0 && !grounded) || z === 0 || x === w - 1 || y === h - 1 || z === d - 1) reach((y * d + z) * w + x);
  }
  while (stack.length) {
    const i = stack.pop()!, x = i % w, z = Math.floor(i / w) % d;
    if (x > 0) reach(i - 1);
    if (x < w - 1) reach(i + 1);
    if (z > 0) reach(i - w);
    if (z < d - 1) reach(i + w);
    if (i >= layer) reach(i - layer);
    if (i < data.length - layer) reach(i + layer);
  }
  return air;
}

// 素材の名前ごとの、代わりに使う 4 段の色。工房の屋根をギルドの色にするのに使う。
export type Tint = Readonly<Record<string, Ramp>>;
function tinted(name: string, tint: Tint): Color | null {
  const [material = "", stage] = name.split(":"), ramp = tint[material];
  if (ramp === undefined) return null;
  const level = Math.max(0, Math.min(3, Number(stage))), i = Math.min(2, Math.floor(level));
  return new Color(ramp[i]).lerp(new Color(ramp[i + 1]), level - i);
}

// solidify が作った形から、見えない四角を除く。頂点は 1 つ 20 バイト（solidify のままなら 36 バイト）にする。
// 四角は 1 つの建物に数万枚あるので、四角ごとに配列を作らずに数える。open が null なら、どの四角も除かない。
// air を渡すと、逆に、除くはずの四角だけを残す。ただし、外から届かない空きの内側（二重の壁の間など）は、どこからも見えないので残さない。
// air を渡して open が null なら、外から届く空きに接する四角を全部残す。
function trim(kind: keyof VoxelMaterials, from: BufferGeometry, grid: Grid, open: Uint8Array | null, tint: Tint, above: number, air: Uint8Array | null): PackedPart | null {
  const pos = from.getAttribute("position").array, nor = from.getAttribute("normal").array, col = from.getAttribute("color").array, index = from.getIndex()!.array;
  const { min: [x0, y0, z0], size: [w, h, d], names, data } = grid, quads = pos.length / 12;
  const keep = new Uint32Array(quads);
  let kept = 0;
  for (let quad = 0; quad < quads; quad++) {
    // 四角の、1 つ目の角と、向かいの角（v + 6）。
    const v = quad * 12, up = nor[v + 1]!;
    const bare = (open === null && air === null) || Math.max(pos[v + 1]!, pos[v + 7]!) > above;
    if (bare || (air === null && up < 0)) {
      if (bare && air === null) keep[kept++] = quad;
      continue;
    }
    // 四角が接する空きの範囲。向きの軸では 1 マス分だけ。
    let ax = Math.min(pos[v]!, pos[v + 6]!) - x0, bx = Math.max(pos[v]!, pos[v + 6]!) - x0;
    let ay = Math.min(pos[v + 1]!, pos[v + 7]!) - y0, by = Math.max(pos[v + 1]!, pos[v + 7]!) - y0;
    let az = Math.min(pos[v + 2]!, pos[v + 8]!) - z0, bz = Math.max(pos[v + 2]!, pos[v + 8]!) - z0;
    if (up) { if (up < 0) ay--; by = ay + 1; }
    else if (nor[v]) { if (nor[v]! < 0) ax--; bx = ax + 1; }
    else { if (nor[v + 2]! < 0) az--; bz = az + 1; }
    const edge = ax < 0 || ay < 0 || az < 0 || bx > w || by > h || bz > d;
    let seen = open !== null && up >= 0 && edge, near = edge;
    for (let y = ay; !edge && !seen && y < by; y++) for (let z = az; !seen && z < bz; z++) for (let i = (y * d + z) * w + ax, end = i + bx - ax; i < end; i++) {
      if (up >= 0 && open?.[i]) { seen = true; break; }
      if (air?.[i]) near = true;
    }
    if (air === null ? seen : near && !seen) keep[kept++] = quad;
  }
  if (kept === 0) return null;
  // 塗り替える素材の、元の色との比。角の陰の濃さは、元の色との比で残す。
  const swap = names.map(name => {
    const fresh = name === null ? null : tinted(name, tint);
    if (name === null || fresh === null) return null;
    const was = color(name);
    return [fresh.r / was.r, fresh.g / was.g, fresh.b / was.b] as const;
  });
  const painted = swap.some(ratio => ratio !== null);
  const position = new Int16Array(kept * 16), normal = new Int8Array(kept * 16), tone = new Uint16Array(kept * 16);
  const order = kept * 4 > 65535 ? new Uint32Array(kept * 6) : new Uint16Array(kept * 6);
  for (let at = 0; at < kept; at++) {
    const quad = keep[at]!, v = quad * 12;
    let ratio: readonly [number, number, number] | null = null;
    if (painted) {
      // 四角の色の番号。面のすぐ裏のボクセルを読む。
      const x = Math.min(pos[v]!, pos[v + 6]!) - x0 - (nor[v]! > 0 ? 1 : 0), y = Math.min(pos[v + 1]!, pos[v + 7]!) - y0 - (nor[v + 1]! > 0 ? 1 : 0), z = Math.min(pos[v + 2]!, pos[v + 8]!) - z0 - (nor[v + 2]! > 0 ? 1 : 0);
      ratio = swap[data[(y * d + z) * w + x]!] ?? null;
    }
    for (let k = 0; k < 4; k++) {
      const a = v + k * 3, b = (at * 4 + k) * 4;
      for (let c = 0; c < 3; c++) {
        position[b + c] = pos[a + c]!;
        normal[b + c] = nor[a + c]! * 127;
        tone[b + c] = Math.round(Math.min(1, col[a + c]! * (ratio === null ? 1 : ratio[c]!)) * 65535);
      }
      position[b + 3] = 1;
      tone[b + 3] = 65535;
    }
    for (let k = 0; k < 6; k++) order[at * 6 + k] = index[quad * 6 + k]! - quad * 4 + at * 4;
  }
  return { kind, position, normal, color: tone, index: order };
}

const KINDS = ["solid", "glow", "pane"] as const;
// 格子 1 つを、町に置く形の頂点にする。whole が true なら全部、数ならその高さを超える部分だけ裏側も残す。
// rest が true なら、逆に、残さなかった面のうち、近くから見上げると見えるものだけにする（自分の目線で足す分）。"all" なら、残した面も合わせて返す。
// "far" は "all" と同じ面を残し、遠くの木で見分けられない角の陰を省いて四角を大きくまとめる。
export function packShape(grid: Grid, tint: Tint = {}, whole: boolean | number = false, hide?: Cull, rest: boolean | "all" | "far" = false, y = 0): PackedShape {
  // 全部の面を残す形には、足す分がない。
  if (whole === true && rest === true) return { parts: [], faces: 0, bulk: bulkOf(grid) };
  // trim は四角ごとに 4 頂点を読むので、継ぎ目を除くときも頂点を共有しない。
  const materials = createMaterials(), group = solidify(grid, materials, hide, false, { flat: rest === "far", bottomAbove: rest ? EYE_HEIGHT - y : Infinity });
  const open = whole === true || typeof rest === "string" ? null : openCells(grid), air = rest ? airCells(grid, y + grid.min[1] <= 0) : null, parts: PackedPart[] = [];
  for (const mesh of group.children) {
    if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof BufferGeometry)) continue;
    const part = trim(KINDS.find(kind => materials[kind] === mesh.material)!, mesh.geometry, grid, open, tint, typeof whole === "number" ? whole : Infinity, air);
    if (part !== null) parts.push(part);
  }
  return { parts, faces: parts.reduce((sum, { index }) => sum + index.length / 6, 0), bulk: bulkOf(grid) };
}
// n ボクセル角を 1 つにまとめた、粗い格子。自分の目線で、遠くの木に使う。半分より多く空いているところは、空きにする。
export function coarsened({ min, size, data, names }: Grid, n: number): Grid {
  const low = min.map(v => Math.floor(v / n)) as [number, number, number], high = min.map((v, k) => Math.floor((v + size[k]! - 1) / n)) as [number, number, number];
  const coarse = new Grid(...low, ...high), [w, h, d] = coarse.size, seen = Array.from({ length: w * h * d }, () => [] as number[]);
  for (let y = 0, i = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) for (let x = 0; x < size[0]; x++, i++) {
    if (data[i]) seen[coarse.at(Math.floor((x + min[0]) / n), Math.floor((y + min[1]) / n), Math.floor((z + min[2]) / n))]!.push(data[i]!);
  }
  for (let y = 0, i = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++, i++) {
    const ids = seen[i]!;
    if (ids.length * 2 < n ** 3) continue;
    // いちばん多い色にする。
    const count = (id: number) => ids.filter(other => other === id).length;
    coarse.set(x + low[0], y + low[1], z + low[2], names[ids.reduce((a, b) => (count(b) > count(a) ? b : a))]!);
  }
  return coarse;
}
// 同じ材質の頂点と面を一度に連結する。かさは先頭のものを使う。
export function joinShapes(a: PackedShape, ...others: PackedShape[]): PackedShape {
  const shapes = [a, ...others], all = shapes.flatMap(shape => shape.parts);
  const parts = KINDS.flatMap((kind): PackedPart[] => {
    const list = all.filter(part => part.kind === kind);
    if (list.length < 2) return list;
    const size = list.reduce((sum, p) => sum + p.position.length, 0);
    const position = list.some(p => p.position instanceof Float32Array) ? new Float32Array(size) : new Int16Array(size);
    const normal = new Int8Array(size), tone = new Uint16Array(size);
    const index = new Uint32Array(list.reduce((sum, p) => sum + p.index.length, 0));
    let at = 0, next = 0;
    for (const part of list) {
      position.set(part.position, at);
      normal.set(part.normal, at);
      tone.set(part.color, at);
      for (const i of part.index) index[next++] = i + at / 4;
      at += part.position.length;
    }
    return [{ kind, position, normal, color: tone, index }];
  });
  return { parts, faces: shapes.reduce((sum, shape) => sum + shape.faces, 0), bulk: a.bulk };
}

export type GridPiece = readonly [grid: Grid, x?: number, y?: number, z?: number, turn?: number, hide?: Cull | undefined];

// 見本（PR #11 の arena.js の bake）。継ぎ目は回す前に判定する。
// 斜めの面と重なりを避ける微小な高さの差を保つため、ここだけ頂点を小数にする。
export function packPieces(pieces: readonly GridPiece[], rest = false): PackedShape {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const shapes = pieces.map(([grid, x = 0, y = 0, z = 0, turn = 0, hide]) => {
    const c = Math.cos(turn), s = Math.sin(turn), shape = packShape(grid, {}, false, hide, rest, y);
    const parts = shape.parts.map(part => {
      const { position: p, normal: n } = part, position = new Float32Array(p);
      for (let i = 0; i < p.length; i += 4) {
        position[i] = x + c * p[i]! + s * p[i + 2]!;
        position[i + 1] = y + p[i + 1]!;
        position[i + 2] = z - s * p[i]! + c * p[i + 2]!;
        const nx = n[i]!, nz = n[i + 2]!;
        n[i] = Math.round(c * nx + s * nz);
        n[i + 2] = Math.round(-s * nx + c * nz);
        for (let k = 0; k < 3; k++) {
          low[k] = Math.min(low[k]!, position[i + k]!);
          high[k] = Math.max(high[k]!, position[i + k]!);
        }
      }
      return { ...part, position };
    });
    return { ...shape, parts };
  });
  const [first, ...others] = shapes;
  if (!first) throw new Error("組み合わせる格子がない");
  // 回したボクセルの中心を粗い格子に写す。輪の中の空間を埋めない。
  const min = low.map(Math.floor) as [number, number, number], max = high.map(Math.ceil) as [number, number, number];
  const cells = max.map((v, i) => Math.ceil((v - min[i]!) / BULK)) as [number, number, number];
  const full = new Uint8Array(cells[0] * cells[1] * cells[2]);
  for (const [grid, x = 0, y = 0, z = 0, turn = 0] of pieces) {
    const c = Math.cos(turn), s = Math.sin(turn), [w, , d] = grid.size;
    grid.data.forEach((id, i) => {
      if (!id) return;
      const u = grid.min[0] + i % w + 0.5, v = grid.min[2] + Math.floor(i / w) % d + 0.5;
      const a = Math.floor((x + c * u + s * v - min[0]) / BULK);
      const b = Math.floor((y + grid.min[1] + Math.floor(i / (w * d)) + 0.5 - min[1]) / BULK);
      const e = Math.floor((z - s * u + c * v - min[2]) / BULK);
      full[(b * cells[2] + e) * cells[0] + a] = 1;
    });
  }
  return { ...joinShapes(first, ...others), bulk: { min, max, cells, full } };
}

// packShape の頂点を、置ける形にする。中身は、塗り方の種類ごとに 1 つの Mesh（solidify と同じ）。
export function unpackShape({ parts, faces }: PackedShape, materials: VoxelMaterials): VoxelGroup {
  const group: VoxelGroup = Object.assign(new Group(), { faces });
  for (const { kind, position, normal, color: tone, index } of parts) {
    const g = new BufferGeometry();
    // 4 つ組にそろえる（WebGL は、4 バイトの境目にない頂点を読むのが遅い）。色の 4 つ目は不透明度。
    g.setAttribute("position", new BufferAttribute(position, 4));
    g.setAttribute("normal", new BufferAttribute(normal, 4, true));
    g.setAttribute("color", new BufferAttribute(tone, 4, true));
    g.setIndex(new BufferAttribute(index, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const mesh = new Mesh(g, materials[kind]);
    mesh.castShadow = mesh.receiveShadow = kind === "solid";
    group.add(mesh);
  }
  return group;
}

// 物のかさ。視線をさえぎるかを確かめるための、粗い格子（BULK ボクセルの立方体ごとの有無）。
export const BULK = 4;
export type Bulk = {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly cells: readonly [number, number, number];
  readonly full: Uint8Array<ArrayBuffer>;
};
export function bulkOf({ min, size, data }: Pick<Grid, "min" | "size" | "data">): Bulk {
  const [w, h, d] = size, cells = [Math.ceil(w / BULK), Math.ceil(h / BULK), Math.ceil(d / BULK)] as const;
  const full = new Uint8Array(cells[0] * cells[1] * cells[2]);
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    if (data[(y * d + z) * w + x]) full[((y >> 2) * cells[2] + (z >> 2)) * cells[0] + (x >> 2)] = 1;
  }
  return { min, max: [min[0] + w, min[1] + h, min[2] + d], cells, full };
}
// from から to への線が、かさに当たるところまでの長さ。当たらなければ null。from と to は、形の座標。
export function blockedAt({ min, max, cells, full }: Bulk, from: Vector3, to: Vector3): number | null {
  const a = from.toArray(), b = to.toArray(), length = from.distanceTo(to);
  // 形を囲む箱の中にある区間だけを調べる。
  let near = 0, far = 1;
  for (let k = 0; k < 3; k++) {
    const step = b[k]! - a[k]!;
    if (Math.abs(step) < 1e-9) {
      if (a[k]! < min[k]! || a[k]! >= max[k]!) return null;
      continue;
    }
    const p = (min[k]! - a[k]!) / step, r = (max[k]! - a[k]!) / step;
    near = Math.max(near, Math.min(p, r));
    far = Math.min(far, Math.max(p, r));
  }
  for (let along = near * length; along < far * length; along += BULK / 2) {
    const [x, y, z] = [0, 1, 2].map(k => Math.floor((a[k]! + ((b[k]! - a[k]!) * along) / length - min[k]!) / BULK)) as [number, number, number];
    if (x < 0 || y < 0 || z < 0 || x >= cells[0] || y >= cells[1] || z >= cells[2]) continue;
    if (full[(y * cells[2] + z) * cells[0] + x]) return along;
  }
  return null;
}
