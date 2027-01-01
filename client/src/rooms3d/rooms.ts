import { WORLD_SCALE, type Workshop, tables, workshopLayout } from "@nutmeg/shared";
import { type Cull, Grid, type Placement, hash } from "../voxel/grid";
import { paint } from "../voxel/ground";
import { type Skin, lime, mod, opening, planks, plaster, q, side } from "../voxel/kit";
import { accentOf } from "./accent";
import * as F from "./furniture";

// 部屋（案内所・酒場・工房）の組み立て図。どのボクセルの格子を、部屋のどこに置くかだけを決める。three.js の形にするのは room.ts。
// マスの並びは、案内所と酒場は assets/maps/ の地図、工房は shared/src/town-map.ts の workshopLayout と同じ。長さはボクセルで、部屋のマップの左上の角が原点。
// 手前（入り口側）の壁は、南から見ているあいだは room.ts が消し、回して見たときだけ出る。家具は、地図で歩けないマスか、壁の厚みの中にだけ置く（椅子・腰掛け・敷物・壁の灯りは例外。rooms.test.ts で確かめる）。
// 見本（docs/design/voxel/src/rooms.js）を写したもの。形を変えるときは、先に見本を直す。

const T = WORLD_SCALE.voxelsPerTile, WALL = 62;

// 床の上の点。[x, z]
export type Spot = readonly [x: number, z: number];
// 格子と、それを置く場所。同じ格子を何か所にも置ける。
export type Piece = { readonly grid: Grid; readonly cull?: Cull; readonly at: readonly Placement[]; readonly floor?: true };
// 壁の平らな面。硝子か、文字の看板。x と y は面の真ん中、z は壁の表からの出入り。
export type Pane = { readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly h: number };
// 自分や部屋の中を隠すかもしれない、まっすぐな面。from から to まで、height の高さで立つ。
// inward は、壁が部屋の中を向く向き。両側が部屋の物（仕切り・ピアノ）には付けない。
export type Screen = { readonly from: Spot; readonly to: Spot; readonly height: number; readonly inward?: Spot };
// 壁や仕切りの端の、厚みの面。壁に沿った向きから見ると、面の線とは交わらず、この端の面が自分を隠す。
const ends = (tips: readonly Spot[], [a, b]: readonly [Spot, Spot], height: number): Screen[] =>
  tips.map(([x, z]) => ({ from: [x + a[0], z + a[1]], to: [x + b[0], z + b[1]], height }));
// 一緒に消したり透かしたりするひとまとまり。床と家具で 1 つ、壁は 1 枚ごとに 1 つ（掛けた物も一緒に消す）。
export type Part = {
  readonly at: { readonly x: number; readonly z: number; readonly turn: number };
  readonly pieces: Piece[];
  readonly glass: Pane[];
  sign?: Pane & { readonly text: string };
  readonly screens: readonly Screen[];
};
// 点の光。always は昼も明るい光（暖炉）。hanger は、その真下に物があってランタンを光の位置からずらすときの、吊る位置。
export type Glow = { readonly at: readonly [x: number, y: number, z: number]; readonly power: number; readonly reach?: number; readonly always?: true; readonly hanger?: readonly [x: number, z: number] };
export type RoomPlan = { readonly parts: readonly Part[]; readonly glows: readonly Glow[] };

// 部屋の座標にそのまま物を置く、ひとまとまり。
export const loose = (screens: readonly Screen[] = []): Part => ({ at: { x: 0, z: 0, turn: 0 }, pieces: [], glass: [], screens });
export const put = (part: Part, grid: Grid, x: number, y: number, z: number, turn = 0): void => { part.pieces.push({ grid, at: [[x, y, z, turn]] }); };
export const lampOn = (wall: Part, u: number, y: number): void => put(wall, F.wallLamp(), u, y, 1);

export const wood = (x: number, z: number): string => paint.f(x, z) ?? "timber:0.75";
const tiles = (x: number, z: number): string => {
  if (mod(x, 23) === 0 || mod(z, 23) === 0) return "lime:1";
  return (Math.floor(x / 23) + Math.floor(z / 23)) & 1 ? `mist:${q(1.25 + hash(x >> 3, z >> 3) * 0.3)}` : `lime:${q(2 + hash(x >> 3, z >> 3, 2) * 0.3)}`;
};

// 床と家具。rects は床の四角（マス）、color は床の色（ボクセルの場所から決める）。
export function floor(rects: readonly { readonly x: number; readonly y: number; readonly width: number; readonly depth: number }[], color: (x: number, z: number) => string): Part {
  const part = loose();
  for (const { x, y, width, depth } of rects) {
    const w = Math.round(width * T), d = depth * T, g = new Grid(0, -5, 0, w - 1, 0, d - 1);
    g.box(0, -5, 0, w - 1, -1, d - 1, "timber:0.5").box(0, 0, 0, w - 1, 0, d - 1, (a, _, b) => color(a + x * T, b + y * T));
    part.pieces.push({ grid: g, at: [[x * T, -1, y * T, 0]], floor: true });
  }
  return part;
}

// 壁の塗り。腰の板と、上の漆喰、間の見切り
const panelled = (mat: string, rim: string) => (s: number): Skin => (u, y) => (y < 18 ? planks(u, y) : y < 20 ? rim : y > 57 ? "timber:1.5" : plaster(mat, s)(u, y + 40));
const SKINS = {
  tavern: (s: number): Skin => (u, y) =>
    y < 22 ? (y === 21 ? "slate:2.5" : lime(u, y, s, 1.75).replace("lime", "stone"))
    : y < 24 ? "timber:1.75"
    : mod(u, 46) < 4 ? `timber:${mod(u, 46) === 0 ? 0.5 : 1.25}`
    : y > 57 ? "timber:1.25"
    : plaster("ochre", s)(u, y + 40),
  office: (s: number): Skin => (u, y) => (y < 20 ? (mod(u, 8) === 0 ? "sea:0.25" : "sea:1") : y < 22 ? "sea:1.75" : y > 57 ? "lime:2.5" : plaster("lime", s)(u, y + 40)),
  shop: panelled("rose", "timber:2.25"),
  bench: panelled("mist", "timber:2.25"),
  gallery: panelled("sage", "gold:1.5"),
  shed: (): Skin => (u, y) => (y > 57 ? "timber:1.5" : planks(u, y)),
} as const;

// 壁の向き。奥（N）・右（E）・左（W）・手前（S）。turn は、壁を中から見て右へ行く向きが +x になる回し方。
const SIDES = {
  N: { turn: 0, along: [1, 0], inward: [0, 1] },
  E: { turn: -Math.PI / 2, along: [0, 1], inward: [-1, 0] },
  W: { turn: Math.PI / 2, along: [0, -1], inward: [1, 0] },
  S: { turn: Math.PI, along: [-1, 0], inward: [0, -1] },
} as const;
type WallOptions = {
  readonly height?: number;
  // 窓。[u, y, 幅, 高さ]（u は真ん中、y は下の端）
  readonly windows?: readonly (readonly [u: number, y: number, w: number, h: number])[];
  // 棚を収めるくぼみ。[左, 右, 下, 上]
  readonly niches?: readonly (readonly [a: number, b: number, y0: number, y1: number])[];
  // 戸口の真ん中。下の段は、doorway の石の柱が収まる幅に切る。
  readonly doors?: readonly number[];
};
// 壁 1 枚。原点は、その壁を中から見て左の床の角。u は、そこから右へ測る
export function wall(dir: keyof typeof SIDES, x: number, z: number, length: number, skin: Skin, { windows = [], niches = [], height = WALL, doors = [] }: WallOptions = {}): Part {
  const { turn, along, inward } = SIDES[dir], thick = 9;
  const g = new Grid(-1, 0, -thick, length, height + 1, 5), f = side(g, { x0: 0, x1: length - 1, z0: -thick + 1, z1: 0 }, "S");
  g.box(0, 0, -thick + 1, length - 1, height, 0, (u, y, d) => (y === height ? "lime:2.5" : d === 0 ? skin(u, y) : d === -thick + 1 ? "lime:1.5" : "lime:1"));
  g.box(0, 0, 1, length - 1, 3, 1, "timber:0.75");
  for (const [a, b, y0, y1] of niches) g.cut(a, y0, -thick + 1, b, y1, 1);
  for (const door of doors) {
    opening(f, door, 0, { w: 24, h: 42, kind: "round", depth: thick, rim: 4, inside: () => null });
    g.cut(door - 16, 0, -thick + 1, door + 15, 14, 1);
  }
  const from: Spot = [x, z], to: Spot = [x + along[0] * length, z + along[1] * length];
  const part: Part = {
    at: { x, z, turn }, pieces: [], glass: [],
    screens: [{ from, to, height, inward }, ...ends([from, to], [[0, 0], [-inward[0] * thick, -inward[1] * thick]], height)],
  };
  for (const [u, y, w, h] of windows) {
    opening(f, u, y, { w, h, kind: "round", depth: thick, rim: 2, inside: (a, b) => (a === 0 || mod(b, 9) === 8 ? "timber:1" : null) });
    f.box(u - w / 2 - 3, y - 2, 1, u + w / 2 + 2, y - 1, 4, (_, b) => `timber:${b === y - 1 ? 2.25 : 1}`);
    part.glass.push({ x: u, y: y + h / 2, z: -thick + 0.05, w: w + 2, h: h + 2 });
  }
  put(part, g, 0, 0, 0);
  return part;
}

// 南か東の壁。原点は中から見て左の床の角。exit は南なら x、東なら z。戸口はマスの真ん中にあるので、ボクセルが柱とそろうように半分ずらす。
export const front = (x: number, z: number, length: number, exit: number | readonly number[], skin: Skin, windows: NonNullable<WallOptions["windows"]>, height = WALL, dir: "S" | "E" = "S"): Part => {
  const exits = typeof exit === "number" ? [exit] : exit;
  const doors = exits.map(at => (dir === "S" ? x - at : at - z) + 0.5);
  return wall(dir, x + (dir === "S" ? 0.5 : 0), z - (dir === "E" ? 0.5 : 0), length, skin, { windows, height, doors });
};

// 低く切った仕切り。奥の部屋まで見通せるようにする
function divider(x: number, z0: number, z1: number, skin: Skin): Part {
  const g = new Grid(0, 0, z0, 9, 30, z1);
  g.box(0, 0, z0, 8, 28, z1, (a, y, b) => (y === 28 ? "timber:2.25" : y === 27 ? "timber:1.25" : a === 0 || a === 8 || b === z1 ? skin(b + 200, y) : "lime:1"));
  const from: Spot = [x, z0], to: Spot = [x, z1 + 1];
  const part = loose([{ from, to, height: 29 }, ...ends([from, to], [[-4, 0], [5, 0]], 29)]);
  put(part, g, x - 4, 0, 0);
  return part;
}

// 斜め上から見えない棚板や家具の下面は、自分の目線でだけ roomExtras が足す。
export const seenFromAbove = (parts: readonly Part[]): Part[] =>
  parts.map(part => ({ ...part, pieces: part.pieces.map(piece => ({ ...piece, cull: (_x: number, _z: number, _nx: number, ny: number) => ny < 0 })) }));

// 壁を消しているあいだも残る、敷居と短い石の柱、赤い敷物。x, z は床の縁にある戸口の中心（マス）。
// step は、縁の外に石段を付けるか（案内所は、出口のマスが石段の代わりに張り出している）。
export function doorway(room: Part, x: number, z: number, step = true, dir: "S" | "E" = "S"): void {
  const g = new Grid(-16, -4, -2, 16, 34, 12);
  if (step) g.box(-12, -4, 0, 11, -1, 11, (_, y) => `lime:${y === -1 ? 2.25 : 1.5}`);
  for (const s of [-16, 12]) g.box(s, -4, 0, s + 3, 14, 8, (_, y) => `lime:${y === 14 ? 2.75 : mod(y, 7) === 0 ? 1.25 : 2}`);
  const turn = dir === "E" ? Math.PI / 2 : 0, { inward } = SIDES[dir];
  put(room, g, x * T, 0, z * T, turn);
  put(room, F.rug(13, 7, "red"), x * T + inward[0] * 12, 0, z * T + inward[1] * 12, turn);
}

// 港の案内所（assets/maps/harbor-office.json）
export function office(): RoomPlan {
  const skin = SKINS.office(4), openings: WallOptions = { windows: [[62, 26, 18, 26], [146, 26, 18, 26]], niches: [[87, 121, 4, 46]] };
  const room = floor([{ x: 1, y: 1, width: 5, depth: 9 }, { x: 3, y: 10, width: 1, depth: 1 }], tiles);
  const n = wall("N", T, T, 5 * T, skin), e = wall("E", 6 * T, T, 9 * T, skin, openings), w = wall("W", T, 10 * T, 9 * T, skin, openings);
  put(n, F.chart(74, 34), 20, 24, 1);
  lampOn(n, 9, 30);
  lampOn(n, 106, 30);
  // 壁の厚みに収めた棚と、上陸した人の荷札の掛け具
  put(e, F.shelf(34, 3, "mail", { seed: 3, step: 13, y0: 4 }), 87, 0, -7);
  put(w, F.shelf(34, 3, "book", { seed: 5, step: 13, y0: 4 }), 87, 0, -7);
  lampOn(e, 24, 30);
  lampOn(w, 184, 30);
  put(e, F.banner("sea", 32), 186, 24, 1);
  put(w, F.banner("sea", 32), 24, 24, 1);
  // カウンター 3 マス。呼び鈴と宿帳
  put(room, F.counter(34, "sea").box(-2, 21, 3, 3, 21, 7, "gold:1.5").box(-1, 22, 4, 2, 24, 6, "gold:2.5"), 3.5 * T, 0, 3.5 * T);
  put(room, F.rug(24, 56, "sea"), 3.5 * T, 0, 6.8 * T);
  doorway(room, 3.5, 10, false);
  const s = front(6 * T, 10 * T, 5 * T, 3.5 * T, skin, [[18, 28, 14, 22], [98, 28, 14, 22]]);
  // 奥のランタンは、吊り元の横の面が梁の横の面と重ならないよう、1 ボクセルずらして梁の中に収める。
  return { parts: [room, n, e, w, s], glows: [{ at: [3.5 * T, 50, 3 * T], power: 1 }, { at: [3.5 * T, 50, 7.5 * T], power: 0.7, hanger: [3.5 * T, 7.5 * T + 1] }] };
}

// 酒場（assets/maps/tavern.json）。上の 2 マスが壁
export function tavern(): RoomPlan {
  const W = 22, D = 15, skin = SKINS.tavern(7);
  // 2D の町の絵（client/src/tavern.ts）の px を、ボクセルにする。
  const px = (n: number) => (n / 16) * T;
  const room = floor([{ x: 0, y: 2, width: W, depth: D - 2 }], wood);
  const n = wall("N", 0, 2 * T, W * T, skin, { niches: [[29, 62, 0, 32]], windows: [6.4, 9.4, 11.6].map(x => [Math.round(x * T), 28, 20, 26] as const) });
  const e = wall("E", W * T, 2 * T, 13 * T, skin, { windows: [[60, 28, 18, 26], [226, 28, 18, 26]] });
  const w = wall("W", 0, D * T, 13 * T, skin, { windows: [[70, 28, 18, 26], [160, 28, 18, 26]] });
  put(n, F.fireplace(), 2 * T, 0, -13);
  put(n, F.shelf(200, 3, "bottle", { seed: 2, step: 14, y0: 14 }), Math.round(12.8 * T), 0, 1);
  put(e, F.roomDoor(), Math.round(6.9 * T), 0, 1);
  for (const u of [118, 200]) lampOn(e, u, 32);
  for (const u of [24, 116, 210, 276]) lampOn(w, u, 32);
  lampOn(n, 176, 32);
  put(room, F.rug(40, 21, "red"), px(36), 0, px(57));
  // ピアノ。開いた蓋は人の背より高いので、後ろに立った自分を隠すときは透かす。面は、蓋の手前の縁・右の斜めの縁・奥行き
  const pianoX = px(137), pianoZ = px(57);
  const lid = (x0: number, z0: number, x1: number, z1: number, height: number): Screen => ({ from: [pianoX + x0, pianoZ + z0], to: [pianoX + x1, pianoZ + z1], height });
  const piano = loose([lid(-21, 12, 10, 12, 57), lid(10, 12, 35, -14, 50), lid(0, -24, 0, 12, 50)]);
  put(piano, F.piano(), pianoX, 0, pianoZ);
  // ピアノの椅子と、L 字のカウンター、その腰掛け 6 脚
  put(room, F.stool(), 6.5 * T, 0, 3.6 * T);
  put(room, F.bar(208, 20, 43), px(202), 0, px(40));
  room.pieces.push({ grid: F.stool(), at: Array.from({ length: 6 }, (_, i) => [px(228 + i * 20), 0, px(66), 0] as const) });
  // 丸テーブル 10 卓と、椅子 4 脚ずつ。上に載る物は 4 通り
  for (const k of [0, 1, 2, 3]) {
    room.pieces.push({ grid: F.roundTable(k), at: tables.filter((_, i) => i % 4 === k).map(([x, y]) => [(x + 0.5) * T, 0, (y + 0.5) * T, k] as const) });
  }
  room.pieces.push({
    grid: F.chair("red"),
    at: tables.flatMap(([x, y], k) => [0, 1, 2, 3].map(i => {
      const a = (((k * 30) % 90) * Math.PI) / 180 + (i * Math.PI) / 2;
      return [(x + 0.5) * T + Math.sin(a) * 24, 0, (y + 0.5) * T - Math.cos(a) * 24, -a] as const;
    })),
  });
  put(room, F.plant(0), 0.55 * T, 0, 13.6 * T);
  put(room, F.plant(2), 21.45 * T, 0, 6.5 * T);
  doorway(room, 11.5, D);
  const s = front(W * T, D * T, W * T, 11.5 * T, skin, [60, 150, 334, 424].map(u => [u, 28, 18, 26] as const));
  for (const u of [105, 206, 278, 379]) lampOn(s, u, 32);
  return {
    parts: [room, n, e, w, s, piano],
    glows: [
      { at: [2 * T, 22, 2.5 * T], power: 1.3, always: true },
      { at: [16.5 * T, 46, 5 * T], power: 1 }, { at: [6 * T, 46, 9.5 * T], power: 0.9 }, { at: [16 * T, 46, 10.5 * T], power: 0.9 },
    ],
  };
}

// 作業小屋の壁の、道具の掛け板
function tools(): Grid {
  const g = new Grid(0, 0, 0, 50, 34, 4);
  g.box(0, 0, 0, 49, 32, 1, (x, y) => (x < 2 || x > 47 || y < 2 || y > 30 ? "timber:2" : "timber:0.75"));
  for (let i = 0; i < 5; i++) {
    const x = 6 + i * 9;
    g.box(x, 8, 2, x + 1, 22, 3, "timber:2.5").box(x - 2, 20 + (i % 3), 2, x + 3, 24 + (i % 2) * 2, 3, i % 2 ? "steel:1.5" : "steel:1");
  }
  return g;
}
// 展示室の、港町の絵
function picture(w: number, h: number, seed: number): Grid {
  return new Grid(0, 0, 0, w, h, 2).box(0, 0, 0, w, h, 1, (x, y) => {
    if (Math.min(x, y, w - x, h - y) < 2) return "gold:1.75";
    if (y < h * 0.4 + Math.sin(x / 4 + seed) * 2) return hash(x >> 2, y >> 1, seed) > 0.75 ? "sea:3" : "sea:2";
    if (y < h * 0.55 + (hash(x >> 2, seed) > 0.5 ? 5 : 0)) return (["rose:2", "ochre:2", "lime:2"] as const)[mod((x >> 2) + seed, 3)];
    return "mist:2.75";
  });
}

// 工房の中。左から作業場・店先・展示室（PJ の 2 段から）。机の数と並べ方は、ギルドの人数から workshopLayout が決める
export function workshop(shop: Workshop): RoomPlan {
  const { vertical, bench, store, gallery, width: W, height: D } = workshopLayout(shop);
  const PJ = shop.kind === "PJ", color = accentOf(shop.color), top = D - 5;
  const sb = SKINS.bench(3), ss = PJ ? SKINS.shop(5) : SKINS.shed(), sg = SKINS.gallery(6);
  const room = floor([
    { x: 0, y: 1, width: bench, depth: D - 1 }, { x: bench, y: top + 1, width: W - bench, depth: 4 },
    // 店先より奥まで続く作業場の、右の縁
    ...(top > 0 ? [{ x: bench, y: 1, width: 16 / T, depth: top }] : []),
  ], wood);
  const sight = (u: number): readonly [number, number, number, number] => [u, 28, 18, 24];
  // 作業場
  const n = wall("N", 0, T, bench * T, sb, { windows: [sight(34), sight(bench * T - 34)] });
  const w = wall("W", 0, D * T, (D - 1) * T, sb, { windows: [0.3, 0.7].map(k => sight(Math.round((D - 1) * T * k))) });
  put(n, F.banner(color, 34), (bench * T) / 2, 22, 1);
  lampOn(w, Math.round((D - 1) * T * 0.5), 32);
  const chairs: Placement[] = [];
  const desk = (x: number, y: number, turn: number, seed: number) => put(room, F.desk(seed, color), (x + 0.5) * T, 0, (y + 0.5) * T, turn);
  // 机は背中合わせ、座る側が外を向く
  if (vertical) for (let y = 2; y < D - 1; y++) {
    desk(2, y, -Math.PI / 2, y);
    desk(3, y, Math.PI / 2, y + 5);
    chairs.push([1.35 * T, 0, (y + 0.5) * T, Math.PI / 2], [4.65 * T, 0, (y + 0.5) * T, -Math.PI / 2]);
  } else for (const y of [2, 7]) for (let x = 1; x < bench - 1; x++) {
    desk(x, y + 1, Math.PI, x + y);
    desk(x, y + 2, 0, x + y + 3);
    chairs.push([(x + 0.5) * T, 0, (y + 0.35) * T, 0], [(x + 0.5) * T, 0, (y + 3.65) * T, Math.PI]);
  }
  room.pieces.push({ grid: F.chair(color), at: chairs });
  // 店先
  const sx = store * T, z = (top + 1) * T, off = T / 2;
  const nw = wall("N", (bench + 0.5) * T, z, Math.round(5.5 * T), ss, { niches: PJ ? [[14, 45, 12, 58], [97, 124, 12, 58]] : [] });
  if (PJ) {
    put(nw, F.shelf(30, 3, "ware", { seed: 4, accent: color, step: 14, y0: 12 }), 14, 0, -7);
    put(nw, F.shelf(26, 3, "ware", { seed: 8, accent: color, step: 14, y0: 12 }), 97, 0, -7);
  } else put(nw, tools(), off + 2, 22, 1);
  put(nw, F.banner(color, 25), off + (PJ ? 58 : 98), 24, 1);
  lampOn(nw, off + 74, 34);
  nw.sign = { x: off + 58, y: 57, z: 2.2, w: 40, h: 10, text: `${shop.name}の工房` };
  put(room, F.counter(21, color), sx + 23, 0, z + 12);
  put(room, F.rug(26, 13, color), sx + 2.5 * T, 0, z + 2.5 * T);
  doorway(room, store + 2.5, D);
  const parts = [room, n, w, divider((bench + 0.5) * T, T, (D - 1) * T - 1, sb), nw];
  const glows: Glow[] = [{ at: [3 * T, 46, (D / 2 + 0.5) * T], power: 1 }, { at: [sx + 2.5 * T, 46, z + 2.4 * T], power: 1 }];
  // 展示室
  if (gallery) {
    const gx = (store + 6) * T, ng = wall("N", (store + 5.5) * T + off / 2 + 0.25, z, Math.round(5.5 * T) - 6, sg);
    put(ng, picture(30, 22, 1), 10, 26, 1);
    put(ng, picture(34, 24, 4), 76, 26, 1);
    put(ng, F.banner(color, 32), 58, 24, 1);
    lampOn(ng, 46, 34);
    for (const i of [0, 1] as const) put(room, F.showcase(i, color), gx + 23, 0, z + (i * 2 + 0.5) * T);
    parts.push(divider((store + 5.5) * T, z, (D - 1) * T - 1, ss), ng);
    glows.push({ at: [gx + 2.6 * T, 46, z + 2 * T], power: 0.9 });
  }
  parts.push(wall("E", W * T, z, 4 * T, gallery ? sg : ss, { windows: [sight(46)] }));
  // 手前の壁は 1 枚で、塗りを部屋ごとに変える。u は右から測るので、仕切りの場所も右からにする。
  const shopEnd = (W - bench - 0.5) * T, shopStart = gallery ? (W - store - 5.5) * T : 0, exit = (W - store - 2.5) * T;
  const s = front(W * T, D * T, W * T, (store + 2.5) * T, (u, y) => (u > shopEnd ? sb : u < shopStart ? sg : ss)(u, y),
    [Math.round(shopEnd + (bench * T) / 4), Math.round(shopEnd + (bench * T * 3) / 4), ...(gallery ? [Math.round(shopStart / 2)] : [])].map(sight));
  put(s, F.banner(color, 34), Math.round(shopEnd + (bench * T) / 2), 22, 1);
  for (const side of [-34, 34]) lampOn(s, Math.round(exit + side), 32);
  parts.push(s);
  return { parts, glows };
}
