import { WORLD_SCALE } from "@nutmeg/shared";
import { Grid, color, hash } from "../voxel/grid";
import { compass, paint } from "../voxel/ground";
import { lime, mod, q } from "../voxel/kit";
import type { Placement } from "../voxel/grid";
import { HILL, HILL_ROWS, SIZE, STAIRS, TILES, kindAt, levelAt } from "./relief";

// 町の地面・岸・海岸線・町の外の丘。見本（docs/design/voxel/src/world.js）の land・edges・country・shoreline を写したもの。
// どれも three.js の部品を作らず、絵の画素・頂点・置き場所だけを返す（組み立ては shapes.worker.ts、置くのは world.ts）。
// 見本は町の真ん中が原点だが、ここでは地図の左上の角が原点（client/src/view3d.ts と同じ）。
// 高さは relief.ts が決める。

const TILE = WORLD_SCALE.voxelsPerTile;
// 海の面の高さ。
export const WATER = -9;

type PaintGround = (x: number, z: number) => string;
// 道は小さな丸石、区画は大きな敷石、広場は縁取りのある石畳
const cobble: PaintGround = (x, z) => {
  const r = Math.floor(z / 6), u = x + mod(r, 2) * 4 + Math.floor(hash(r, 41) * 3), n = Math.floor(u / 8), e = mod(u, 8), v = mod(z, 6);
  if (e === 0 || v === 0 || ((e === 1 || e === 7) && (v === 1 || v === 5))) return "stone:1.25";
  return `stone:${q(2.1 + (hash(n, r, 42) - 0.5) * 0.9 + (v === 1 ? 0.15 : 0))}`;
};
const slab: PaintGround = (x, z) => {
  const a = mod(x, 23), b = mod(z, 23);
  return a === 0 || b === 0 ? "lime:1" : `lime:${q(1.6 + hash(Math.floor(x / 23), Math.floor(z / 23), 43) * 0.5 - (hash(x >> 2, z >> 2, 44) > 0.93 ? 0.25 : 0))}`;
};
const PLAZA = [14 * TILE, 15 * TILE, 34 * TILE - 1, 27 * TILE - 1] as const, ROSE = [24 * TILE, 22 * TILE + 12] as const, rose = compass(...ROSE, 58);
const plaza: PaintGround = (x, z) => {
  const r = rose(x, z);
  if (r) return r;
  const e = Math.min(x - PLAZA[0], z - PLAZA[1], PLAZA[2] - x, PLAZA[3] - z);
  if (e < 3) return `lime:${mod(x + z, 14) === 0 ? 1 : 2.25}`;
  if (e > 12 && e < 17) return mod(x + z, 9) === 0 ? "slate:1" : `slate:${q(2 + hash(((x + z) / 9) | 0, 5) * 0.5)}`;
  // 羅針盤から八方へ伸びる帯
  const dx = Math.abs(x - ROSE[0]), dz = Math.abs(z - ROSE[1]);
  if ((dx < 4 || dz < 4 || Math.abs(dx - dz) < 5) && e > 16) return `stone:${q(2.1 + hash(x >> 3, z >> 3, 45) * 0.4)}`;
  return paint.p(x, z) ?? "stone:1.5";
};
const pier: PaintGround = (x, z) => paint.f(x, z) ?? "timber:0.25";
// 種類ごとの塗り方。書いていない種類（区画・工房・屋根・正面・扉）は、敷石。
const INK: Readonly<Record<string, PaintGround>> = { sand: paint.s, pier, plaza, road: cobble, grass: paint.g, hill: paint.g, cliff: paint.g, tree: paint.g, rock: paint.g };

// 地面の絵。1 画素 = 1 ボクセル、RGBA、上の行から。
export function carpet(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(SIZE * SIZE * 4), seen = new Map<string, readonly number[]>();
  const rgb = (name: string) => {
    let c = seen.get(name);
    if (c === undefined) {
      const hex = color(name).getHex();
      seen.set(name, c = [hex >> 16, (hex >> 8) & 255, hex & 255]);
    }
    return c;
  };
  const soft = (kind: string) => kind === "grass" || kind === "hill" || kind === "cliff" || kind === "tree" || kind === "sand";
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    let k = kindAt((x / TILE) | 0, (z / TILE) | 0)!;
    if (k === "sea") k = "sand";
    // 草は、隣の石や砂の上へ少しはみ出す
    const near = kindAt(Math.floor((x + (hash(x >> 2, z >> 2, 13) - 0.5) * 9) / TILE), Math.floor((z + (hash(x >> 2, z >> 2, 14) - 0.5) * 9) / TILE));
    if (near !== null && ((soft(near) && k !== "pier" && k !== "plaza") || (soft(k) && near === "sand"))) k = near;
    data.set(rgb((INK[k] ?? slab)(x, z)), (z * SIZE + x) * 4);
    data[(z * SIZE + x) * 4 + 3] = 255;
  }
  return data;
}

// 町の外の丘に敷く草の絵。1 画素 = 1 ボクセルで、TURF × TURF をくり返して貼る。面の色（outskirts の color）を掛けて使うので、
// 町の草の色（HILL_BASE）を白とした明るさで描く。
export const TURF = 184;
const HILL_BASE = "grass:2";
export function turf(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(TURF * TURF * 4), base = color(HILL_BASE), seen = new Map<string, readonly number[]>();
  // 明るい草は 1 を超えるので、半分にして描き、面の色を 2 倍にして戻す。
  const level = (value: number, by: number) => Math.min(255, Math.round((value / by / 2) * 255));
  for (let z = 0; z < TURF; z++) for (let x = 0; x < TURF; x++) {
    const name = paint.g(x, z);
    let c = seen.get(name);
    if (c === undefined) {
      const tone = color(name);
      seen.set(name, c = [level(tone.r, base.r), level(tone.g, base.g), level(tone.b, base.b), 255]);
    }
    data.set(c, (z * TURF + x) * 4);
  }
  return data;
}

// 地面の面。同じ高さで横に続くマスは 1 枚にまとめる。[左のマス, 上のマス, 横のマスの数, 高さ]
export type Strip = readonly [x: number, y: number, width: number, level: number];
function runs(top: number, bottom: number, level: (y: number) => number, laid: (kind: string) => boolean): Strip[] {
  const out: Strip[] = [];
  for (let y = top; y < bottom; y++) for (let x = 0; x < TILES; x++) {
    if (!laid(kindAt(x, y)!)) continue;
    let w = 1;
    while (x + w < TILES && laid(kindAt(x + w, y)!)) w++;
    out.push([x, y, w, level(y)]);
    x += w;
  }
  return out;
}
// 海と石段のほかのマスの面。hill が丘の上、low がその下。
export const strips = () => ({
  hill: runs(0, HILL_ROWS, levelAt, kind => kind !== "stairs"),
  low: runs(HILL_ROWS, TILES, levelAt, kind => kind !== "sea"),
});
// 丘の縁の真下の地面。丘に穴を開けたとき（cutaway.ts）だけ見える。
export const cellar = (): Strip[] => runs(HILL_ROWS - 5, HILL_ROWS, () => 0, () => true);

// 岸壁の 1 区切り（1 マス分）。原点は左の端で、+z が海。海の面より下は、少しだけ作る。
export function quay(): Grid {
  const h = 24, low = 12, g = new Grid(0, low, -3, TILE - 1, h, 2);
  for (let x = 0; x < TILE; x++) for (let y = low; y <= h - 3; y++) g.set(x, y, 0, lime(x, y, 1, y < 6 ? 1.25 : 1.7));
  return g.box(0, h - 2, -3, TILE - 1, h, 2, (x, y) => `lime:${y === h ? (x === 0 ? 1.5 : 2.6) : 1.75}`);
}
// 丘の壁の 1 区切り（1 マス分）。原点は左の端の下で、+z が低い側。ivy が 1 なら蔦、2 なら花の咲いた蔦が、上から垂れる。
export function hillWall(ivy: 0 | 1 | 2): Grid {
  const h = HILL, seed = 2 + ivy, g = new Grid(0, 0, -3, TILE - 1, h, 2);
  for (let x = 0; x < TILE; x++) for (let y = 0; y <= h - 3; y++) g.set(x, y, 0, lime(x, y, seed, y < 6 ? 1.25 : 1.7));
  g.box(0, h - 2, -3, TILE - 1, h, 2, (x, y) => `lime:${y === h ? (x === 0 ? 1.5 : 2.6) : 1.75}`);
  if (ivy) for (let x = 0; x < TILE; x++) for (let y = 0; y < h; y++) {
    const m = x >> 1, r = y >> 1, long = h * (0.25 + 0.7 * hash(m, seed, 3)) * Math.sin(((x + 0.5) / TILE) * Math.PI) ** 0.5;
    if (h - y < long && hash(m, r, seed) > 0.22) g.set(x, y, y > h - 4 ? 2 : 1, ivy > 1 && hash(m, r, seed + 1) > 0.6 ? "violet:2" : `grass:${q(0.75 + hash(m, r, seed + 2) * 1.5)}`);
  }
  return g;
}
// 丘の壁を置くところ。丘のマスと、低いマスか石段の境ごとに 1 つ。hillWall の種類ごとに分ける。
export function hillEdges(): readonly [Placement[], Placement[], Placement[]] {
  const out: [Placement[], Placement[], Placement[]] = [[], [], []];
  for (let y = 0; y < HILL_ROWS; y++) for (let x = 0; x < TILES; x++) for (const [dx, dy, turn] of SIDES) {
    const next = kindAt(x + dx, y + dy);
    if (kindAt(x, y) === "stairs" || next === null || (next !== "stairs" && levelAt(y + dy) === HILL)) continue;
    const [a, b] = edgeOf(x, y, turn, 1);
    out[([0, 1, 0, 2, 0] as const)[Math.floor(hash(a | 0, b | 0) * 5)]!].push([a, 0, b, turn]);
  }
  return out;
}
// 丘へ上る石段。4 ボクセル進むごとに、2 ボクセル下りる。原点は、上の端の左の下。
export function stairs(): Grid {
  const width = STAIRS.width * TILE, depth = STAIRS.height * TILE, g = new Grid(0, 0, 0, width - 1, HILL, depth - 1);
  for (let z = 0; z < depth; z++) {
    const h = Math.max(0, HILL - 2 * Math.floor(z / 4) - 2);
    g.box(0, Math.max(0, h - 3), z, width - 1, h, z, (x, y) => `lime:${y < h ? 1.25 : mod(z, 4) === 3 ? 2.75 : q(1.9 + (hash((x + (z >> 2) * 7) >> 4, z >> 2) - 0.5) * 0.5)}`);
  }
  return g;
}
// 砂浜の端。水へ 3 段で下りる
export function beach(): Grid {
  const g = new Grid(-12, -6, 0, 11, 9, 17);
  for (let d = 0; d < 18; d++) for (let x = -12; x < 12; x++) g.box(x, -6, d, x, 8 - Math.floor(d / 2), d, paint.s(x + 400, d + 90));
  return g;
}
// 桟橋の端の桁と杭
export function pierEdge(): Grid {
  const g = new Grid(0, 16, -5, TILE - 1, 34, 1);
  return g.box(0, 26, -1, TILE - 1, 30, 0, (_, y) => `timber:${y === 30 ? 2.25 : 1.25}`).box(3, 16, -4, 7, 34, 0, (_, y) => (y < 22 ? "timber:0.25" : "timber:1"));
}
// マスの 4 つの辺。となりのマスへの向きと、+z をその向きに向ける角度。
const SIDES = [[0, 1, 0], [1, 0, Math.PI / 2], [0, -1, Math.PI], [-1, 0, -Math.PI / 2]] as const;
// マスの辺の、低い側から見て左の端から、マスの中へ d だけ入ったところ。
function edgeOf(x: number, y: number, turn: number, d: number): readonly [x: number, z: number] {
  const c = Math.cos(turn), s = Math.sin(turn), h = TILE / 2;
  return [(x + 0.5) * TILE - c * h + s * (h - d), (y + 0.5) * TILE + s * h + c * (h - d)];
}
// 岸のふちに置くもの。陸のマスと海のマスの境ごとに 1 つ。
export function shoreEdges(): { quay: Placement[]; beach: Placement[]; pier: Placement[] } {
  const out = { quay: [] as Placement[], beach: [] as Placement[], pier: [] as Placement[] };
  for (let y = 0; y < TILES; y++) for (let x = 0; x < TILES; x++) for (const [dx, dy, turn] of SIDES) {
    const k = kindAt(x, y);
    if (k === "sea" || kindAt(x + dx, y + dy) !== "sea") continue;
    if (k === "sand") out.beach.push([(x + 0.5 + dx / 2) * TILE, WATER, (y + 0.5 + dy / 2) * TILE, turn]);
    else {
      const [a, b] = edgeOf(x, y, turn, k === "pier" ? 0 : 1);
      if (k === "pier") out.pier.push([a, -30, b, turn]);
      else out.quay.push([a, -24, b, turn]);
    }
  }
  return out;
}

// 海の色に使う、岸からの距離（ボクセル、255 まで）の表。cells × cells の格子で、町の端の margin 外までの範囲。
// 町の外の丘にも岸があるので、見本より広くとる。表の外は、端の値がそのまま続く（丘の岸はまっすぐなので、つながる）。
export const SHORE = { cells: 350, margin: 10 * TILE } as const;
export function shoreline(): Uint8Array<ArrayBuffer> {
  const n = SHORE.cells, s = (SIZE + SHORE.margin * 2) / n;
  const d = Float32Array.from({ length: n * n }, (_, i) => {
    const x = (i % n) * s - SHORE.margin, z = Math.floor(i / n) * s - SHORE.margin, k = kindAt(Math.floor(x / TILE), Math.floor(z / TILE));
    const land = k === null ? outside(Math.floor(x / CELL) * CELL, Math.floor(z / CELL) * CELL) : k !== "sea" && k !== "pier";
    return land ? 0 : 1e4;
  });
  // 近い方から距離を広げる（2 回の走査）
  const g = (x: number, y: number) => (x < 0 || y < 0 || x >= n || y >= n ? 1e4 : d[y * n + x]!);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d[y * n + x] = Math.min(g(x, y), g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + 1.41, g(x + 1, y - 1) + 1.41);
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) d[y * n + x] = Math.min(g(x, y), g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + 1.41, g(x - 1, y + 1) + 1.41);
  return Uint8Array.from(d, v => Math.min(255, v * s));
}

// 町の外の丘。CELL ボクセル角の柱を段々に積み、斜面に家と木を散らす。
export const CELL = TILE * 2;
// 1920×1080 までの画面なら、町の端に立って外を見たときでも、映るのは端からこの距離まで（land.test.ts が、カメラの画角から確かめる）。
// もっと大きな画面では、霧の奥に海が見える。
export const OUTSKIRTS = 30 * CELL;
// 区画（描くかをまとめて決める単位）の、柱の数。
const BLOCK = 8;
// 町の丘の縁から離れた区画は、この数の柱ごとにまとめる。面が少ないので、自分の目線で遠くまで見るときに描く回数を減らす方がよい。
const WIDE_BLOCK = 32;
// 見本の丘の色 4 つのうち、#7dad52 と #5f9449 は design-tokens にないので、草の素材のいちばん近い段で代える。
const HILL_TONES = ["grass:2.25", "grass:2", "grass:1.75", "grass:3"] as const;
// 町の外の、海でないところか。町の西の下と南は海。x と z は柱の左上の角。
export function outside(x: number, z: number): boolean {
  if (x + CELL > 0 && x < SIZE && z + CELL > 0) return false;
  return !(x < SIZE / 2 && z > 28 * TILE) && z <= 43 * TILE;
}
// 町の端からの距離。
const away = (x: number, z: number) => Math.max(-z, Math.abs(x - SIZE / 2) - SIZE / 2, 0);
export function hillHeight(x: number, z: number): number {
  const s = Math.sin, a = x - SIZE / 2, b = z - SIZE / 2;
  const ridge = Math.max(0, s(a * 0.0021 + 1) * 0.5 + s(a * 0.0047 + b * 0.002) * 0.3 + s(b * 0.0035 + a * 0.0011) * 0.35 + 0.75);
  // 町の端に立つ人とカメラの間を、丘がさえぎらない高さまでにする（カメラは 35 度ほど見下ろす）。
  return levelAt(Math.floor(z / TILE)) + Math.round((Math.max(0, away(x, z) - 60) * Math.min(0.3, 0.32 * ridge)) / 14) * 14;
}
export type Outskirts = {
  // 区画ごとの、丘の見える面。cliff は、町の丘の縁の線をまたぐ区画か。uv は、草の絵（turf）の貼り方。color は 1 を超えることがある。
  readonly blocks: readonly {
    readonly cliff: boolean;
    readonly position: Float32Array<ArrayBuffer>;
    readonly normal: Int8Array<ArrayBuffer>;
    readonly uv: Float32Array<ArrayBuffer>;
    readonly color: Float32Array<ArrayBuffer>;
    readonly index: Uint16Array<ArrayBuffer>;
  }[];
  readonly homes: readonly Placement[];
  readonly trees: readonly Placement[];
};
export function outskirts(): Outskirts {
  const homes: Placement[] = [], trees: Placement[] = [], blocks: Outskirts["blocks"][number][] = [];
  // 草の絵に掛ける色。絵は、町の草の色を白とした明るさの半分で描いてある。
  const tone = (name: string) => color(name).multiplyScalar(2);
  const tones = HILL_TONES.map(tone), plain = tone(HILL_BASE), x0 = -OUTSKIRTS, z0 = -OUTSKIRTS, across = (SIZE + OUTSKIRTS * 2) / CELL, down = (OUTSKIRTS + 44 * TILE) / CELL;
  type Block = Record<"position" | "normal" | "uv" | "colors" | "index", number[]> & { readonly cliff: boolean };
  const open = new Map<string, Block>();
  for (let bz = 0; bz < down; bz += BLOCK) for (let bx = 0; bx < across; bx += BLOCK) {
    const cliff = z0 + bz * CELL < HILL_ROWS * TILE && z0 + (bz + BLOCK) * CELL > (HILL_ROWS - 5) * TILE;
    const key = cliff ? `${bx} ${bz}` : `広 ${Math.floor(bx / WIDE_BLOCK)} ${Math.floor(bz / WIDE_BLOCK)}`;
    const block = open.get(key) ?? { cliff, position: [], normal: [], uv: [], colors: [], index: [] };
    open.set(key, block);
    const { position, normal, uv, colors, index } = block;
    const quad = (corners: readonly (readonly [number, number, number])[], n: readonly [number, number, number], c: { r: number; g: number; b: number }) => {
      const at = position.length / 3;
      for (const [x, y, z] of corners) {
        position.push(x, y, z);
        normal.push(...n.map(v => v * 127), 0);
        uv.push((n[0] ? z : x) / TURF, (n[1] ? z : -y) / TURF);
        colors.push(c.r, c.g, c.b);
      }
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    };
    for (let j = bz; j < Math.min(down, bz + BLOCK); j++) for (let i = bx; i < Math.min(across, bx + BLOCK); i++) {
      const x = x0 + i * CELL, z = z0 + j * CELL, X = x + CELL, Z = z + CELL;
      if (!outside(x, z)) continue;
      // 町に続くところは、町の草と同じ色にする
      const h = hillHeight(x, z), c = h === levelAt(Math.floor(z / TILE)) ? plain : tones[Math.floor(hash(Math.floor(x / 184), Math.floor(z / 138), 9) * 3.6) % 4]!;
      quad([[x, h, z], [x, h, Z], [X, h, Z], [X, h, z]], [0, 1, 0], c);
      // 隣より高いところだけ、横の面を作る。隣が海なら、海の面の下まで
      const side = (a: number, b: number) => (outside(a, b) ? hillHeight(a, b) : a + CELL > 0 && a < SIZE && b + CELL > 0 && b < SIZE ? h : WATER - 6);
      const e = side(X, z), w = side(x - CELL, z), s = side(x, Z), n = side(x, z - CELL);
      if (e < h) quad([[X, e, Z], [X, e, z], [X, h, z], [X, h, Z]], [1, 0, 0], c);
      if (w < h) quad([[x, w, z], [x, w, Z], [x, h, Z], [x, h, z]], [-1, 0, 0], c);
      if (s < h) quad([[x, s, Z], [X, s, Z], [X, h, Z], [x, h, Z]], [0, 0, 1], c);
      if (n < h) quad([[X, n, z], [x, n, z], [x, h, z], [X, h, z]], [0, 0, -1], c);
      // 家は町から離れたところに、木は森のところに多く置く
      const out = away(x, z), r = hash(x, z, 81), wood = hash(Math.floor(x / 230), Math.floor(z / 184), 82);
      if (out > 170 && r > 0.95) homes.push([x + CELL / 2, h, z + CELL / 2, hash(z, x) > 0.7 ? 0.35 : 0, 4]);
      else if (out > 25 && r < (wood > 0.55 ? 0.5 : 0.07)) trees.push([x + CELL * hash(x, z, 5), h, z + CELL * hash(x, z, 6), r * 20, 3 + hash(x, z, 7) * 1.5]);
    }
  }
  for (const { cliff, position, normal, uv, colors, index } of open.values())
    if (index.length) blocks.push({ cliff, position: new Float32Array(position), normal: new Int8Array(normal), uv: new Float32Array(uv), color: new Float32Array(colors), index: new Uint16Array(index) });
  return { blocks, homes, trees };
}
