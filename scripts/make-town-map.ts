import { ARENA } from "../shared/src/arena.ts";
import { tables } from "../shared/src/tavern.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { type Rgb, png } from "./png.ts";

// 町の地図（assets/maps/ の Tiled の JSON）と、仮のタイルの絵（assets/tiles/placeholder.png）を作る。
// 屋外の港町（town.json）と、建物の中のマップを書く。
// 地図は Tiled の JSON の形で書くので、Tiled で開いて直せる。Tiled で直したあとにこれを打つと、直したところは消える。

const TILE = 32;
// 配置の版。上げると、町の Durable Object が保存した位置を捨て、全員が船で船着場に着き直す。
// 段階 6 までの 40×30 の仮の町を 1 とし、段階 7 の港町を 2 にした。
const LAYOUT = 3;

type Tile = { readonly x: number; readonly y: number };
type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

// タイルの種類。並びが、タイルセットの中の番号（id）になる。歩けないタイルには walkable=false を付ける。
const KINDS = {
  sea: { color: [52, 104, 150], walkable: false },
  sand: { color: [222, 204, 150], walkable: true },
  pier: { color: [146, 104, 64], walkable: true },
  plaza: { color: [205, 191, 164], walkable: true },
  road: { color: [178, 162, 134], walkable: true },
  grass: { color: [93, 143, 78], walkable: true },
  hill: { color: [126, 164, 92], walkable: true },
  lot: { color: [156, 124, 88], walkable: true },
  roof: { color: [170, 78, 58], walkable: false },
  facade: { color: [222, 206, 176], walkable: false },
  door: { color: [104, 66, 38], walkable: true },
  wall: { color: [84, 88, 108], walkable: false },
  floor: { color: [154, 117, 82], walkable: true },
  counter: { color: [112, 78, 48], walkable: false },
  tree: { color: [46, 91, 51], walkable: false },
  workshop: { color: [156, 124, 88], walkable: true },
  rock: { color: [128, 126, 122], walkable: false },
  // 丘の縁。3D の町では丘が 2 マス分高いので、ここからは下りられない。
  cliff: { color: [104, 128, 84], walkable: false },
  // 丘へ上る石段。
  stairs: { color: [196, 184, 158], walkable: true },
} as const satisfies Record<string, { color: Rgb; walkable: boolean }>;
type Kind = keyof typeof KINDS;
const KIND_NAMES = Object.keys(KINDS) as Kind[];

type Region = { readonly name: string; readonly bgm: string; readonly rects: readonly Rect[] };
// 扉。tile まで歩いて止まると、map の to のマスに出る。to は向こうの扉の前のマスで、扉そのものにはしない（すぐ戻らないように）。
type Door = { readonly name: string; readonly tile: Tile; readonly map: string; readonly to: Tile };
// 建物の区画。建っていれば屋根と正面の壁と扉を描き、まだなら建設予定地の空き地にする。
type Lot = { readonly name: string; readonly rect: Rect; readonly built: boolean };

type MapSpec = {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly ground: readonly Kind[];
  readonly regions: readonly Region[];
  readonly doors: readonly Door[];
  readonly lots: readonly Lot[];
  // 屋外のマップにだけある。船で着いた人が降りるマスと、船が泊まる四角と、広場に建てたもの。
  readonly harbor?: {
    readonly spawn: Tile;
    readonly berth: Rect;
    readonly structures: readonly { readonly name: "tower" | "monitor"; readonly rect: Rect }[];
  };
};

class Ground {
  readonly cells: Kind[];
  readonly width: number;
  readonly height: number;

  constructor(width: number, height: number, kind: Kind) {
    this.width = width;
    this.height = height;
    this.cells = Array.from({ length: width * height }, () => kind);
  }

  at({ x, y }: Tile): Kind | undefined {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? this.cells[y * this.width + x] : undefined;
  }

  put({ x, y }: Tile, kind: Kind): void {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.cells[y * this.width + x] = kind;
  }

  fill(rect: Rect, kind: Kind): void {
    for (const tile of tilesIn(rect)) this.put(tile, kind);
  }
}

function tilesIn({ x, y, width, height }: Rect): Tile[] {
  return Array.from({ length: width * height }, (_, i) => ({ x: x + (i % width), y: y + Math.floor(i / width) }));
}

// ---- 屋外の港町（50×50）。上が奥の丘、下が海。入り江が左下から町の中まで入り込む。----

const TOWN_W = 50;
const TOWN_H = 50;
// この行から下は海。
const SEA_TOP = 44;
// 入り江。左の端から右へ 20 マス、下から 20 マスまで入り込み、右上の角を丸める。
const COVE: Rect = { x: 0, y: 30, width: 20, height: 20 };
const COVE_CORNER_R = 5;
// 岬。右下で海に突き出す。灯台の区画を先に置く。
const CAPE = { cx: 44.5, top: 43, rx: 5.5, ry: 5 };

const PLAZA: Rect = { x: 14, y: 15, width: 20, height: 12 };
// 広場の上の端の鐘楼とモニター。鐘楼は、積み木と下の札・棒が収まる 3×4 マス。モニターは、その右の 5×4 マス。
const STRUCTURES = [
  { name: "tower", rect: { x: 16, y: 15, width: 3, height: 4 } },
  { name: "monitor", rect: { x: 19, y: 15, width: 5, height: 4 } },
] as const;
const ROADS: readonly Rect[] = [
  // 大通り。水辺の上を東西に通る。
  { x: 1, y: 27, width: 48, height: 2 },
  { x: 38, y: 22, width: 1, height: 5 },
  // 丘の道。
  { x: 1, y: 12, width: 48, height: 2 },
  // 広場から丘へ上る道。
  { x: 26, y: 2, width: 2, height: 13 },
  // 入り江の東の岸を、大通りから船着場の根元まで下りる道。
  { x: 21, y: 29, width: 2, height: 15 },
  // 市場通り。船着場からまっすぐ東へ、工房通りまで。
  { x: 21, y: 36, width: 22, height: 2 },
  // 工房通り。丘の道から岬まで。
  { x: 43, y: 14, width: 2, height: 30 },
];
// 丘へ上る石段。丘の道のすぐ上の、下の端の行までが丘。
const STAIRS: Rect = { x: 26, y: 8, width: 2, height: 4 };
// 船着場。入り江の東の岸から、西へ突き出す桟橋。
const PIER: Rect = { x: 11, y: 36, width: 10, height: 2 };
// 船で着いた人が降りるマス（桟橋の先）と、船が泊まるところ（桟橋の先の西の水の上。船は下の海から北へ入ってくる）。
const SPAWN: Tile = { x: 12, y: 36 };
const BERTH: Rect = { x: 8, y: 34, width: 2, height: 5 };

const plots = [[45,15],[45,19],[45,23],[45,30],[39,29],[45,34],[39,33],[45,38],[39,38]] as const;
const WORKSHOPS: readonly Lot[] = plots.map(([x, y], i) => ({
  name: `工房 ${i + 1}`,
  rect: { x, y, width: 4, height: 3 },
  built: false,
}));
const LOTS: readonly Lot[] = [
  { name: "港の案内所", rect: { x: 24, y: 30, width: 6, height: 6 }, built: true },
  { name: "市場・商館", rect: { x: 24, y: 39, width: 10, height: 4 }, built: true },
  { name: "灯台", rect: { x: 43, y: 44, width: 4, height: 4 }, built: false },
  { name: "酒場", rect: { x: 7, y: 20, width: 6, height: 6 }, built: true },
  { name: "学舎", rect: { x: 1, y: 20, width: 5, height: 6 }, built: false },
  { name: "図書館", rect: { x: 35, y: 16, width: 6, height: 6 }, built: true },
  { name: "住宅街", rect: { x: 2, y: 3, width: 10, height: 8 }, built: false },
  { name: "円形闘技場", rect: { x: 14, y: 1, width: 9, height: 9 }, built: true },
  { name: "評議会の館・石碑", rect: { x: 30, y: 4, width: 7, height: 7 }, built: false },
  { name: "総督府", rect: { x: 38, y: 3, width: 6, height: 8 }, built: false },
  { name: "星見の塔", rect: { x: 46, y: 2, width: 3, height: 4 }, built: false },
  ...WORKSHOPS,
];
// 港の案内所の扉。正面の壁の真ん中で、市場通りに向く。
const OFFICE_DOOR: Tile = { x: 26, y: 35 };
const GROVES: readonly Rect[] = [
  { x: 2, y: 15, width: 4, height: 3 },
  { x: 31, y: 31, width: 3, height: 3 },
  { x: 8, y: 15, width: 3, height: 2 },
];

const TOWN_REGIONS: readonly Region[] = [
  { name: "丘", bgm: "hill", rects: [{ x: 0, y: 0, width: TOWN_W, height: 14 }] },
  { name: "広場", bgm: "plaza", rects: [{ x: 0, y: 14, width: 42, height: 15 }] },
  { name: "工房通り", bgm: "workshops", rects: [{ x: 42, y: 14, width: 8, height: 27 }] },
  { name: "船着場", bgm: "pier", rects: [{ x: 0, y: 29, width: 21, height: 21 }] },
  {
    name: "市場通り",
    bgm: "market",
    rects: [
      { x: 21, y: 29, width: 21, height: 12 },
      { x: 21, y: 41, width: 17, height: 9 },
    ],
  },
  { name: "岬", bgm: "cape", rects: [{ x: 38, y: 41, width: 12, height: 9 }] },
];

// ---- 港の案内所の中（7×11）。外の壁で囲み、上の方にカウンター、下の壁の真ん中に外へ出る扉。----

const OFFICE_W = 7;
const OFFICE_H = 11;
const OFFICE_EXIT: Tile = { x: 3, y: OFFICE_H - 1 };
const OFFICE_COUNTER: Rect = { x: 2, y: 3, width: 3, height: 1 };

function inCove({ x, y }: Tile): boolean {
  if (x < COVE.x || x >= COVE.x + COVE.width || y < COVE.y) return false;
  // 右上の角は、半径 COVE_CORNER_R の 4 分の 1 の円で丸める。
  const cx = COVE.x + COVE.width - COVE_CORNER_R;
  const cy = COVE.y + COVE_CORNER_R;
  if (x >= cx && y < cy) return Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= COVE_CORNER_R;
  return true;
}

function onCape({ x, y }: Tile): boolean {
  return y >= SEA_TOP && ((x + 0.5 - CAPE.cx) / CAPE.rx) ** 2 + ((y + 0.5 - CAPE.top) / CAPE.ry) ** 2 <= 1;
}

const LIBRARY_DOOR = { x: 38, y: 21 };
const LIBRARY_EAST = { x: 40, y: 18 };
// 一覧の点は中央の玄関に置く。
const MARKET_DOORS = ([[28, 8], [25, 4], [31, 11]] as const).map(([x, inside]) => ({
  tile: { x, y: 42 }, exit: { x: inside, y: 8 },
}));
const ARENA_DOOR = { x: 18, y: 9 };

function paintTown(): Ground {
  const ground = new Ground(TOWN_W, TOWN_H, "grass");
  ground.fill({ x: 0, y: 0, width: TOWN_W, height: 14 }, "hill");
  for (const tile of tilesIn({ x: 0, y: 0, width: TOWN_W, height: TOWN_H })) {
    if (inCove(tile) || (tile.y >= SEA_TOP && !onCape(tile))) ground.put(tile, "sea");
  }
  // 水に接する陸は砂浜にする（斜めに接するものも）。
  const sea = (tile: Tile) => ground.at(tile) === "sea";
  const shore = tilesIn({ x: 0, y: 0, width: TOWN_W, height: TOWN_H }).filter(
    (tile) => !sea(tile) && [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => sea({ x: tile.x + dx, y: tile.y + dy }))),
  );
  for (const tile of shore) ground.put(tile, "sand");
  ground.fill(PLAZA, "plaza");
  for (const road of ROADS) ground.fill(road, "road");
  // 丘の縁は、石段のほかは歩けない。石段の両わきも、丘の上から横へ落ちないようにふさぐ。
  ground.fill({ x: 0, y: STAIRS.y + STAIRS.height - 1, width: TOWN_W, height: 1 }, "cliff");
  ground.fill({ x: STAIRS.x - 1, y: STAIRS.y, width: STAIRS.width + 2, height: STAIRS.height }, "cliff");
  ground.fill(STAIRS, "stairs");
  for (const lot of LOTS) {
    if (!lot.built) {
      ground.fill(lot.rect, WORKSHOPS.includes(lot) ? "workshop" : "lot");
      continue;
    }
    // 建っている建物は、屋根と、いちばん下の行の正面の壁。扉はそこに開ける。
    const { x, y, width, height } = lot.rect;
    ground.fill({ x, y, width, height: height - 1 }, "roof");
    ground.fill({ x, y: y + height - 1, width, height: 1 }, "facade");
  }
  ground.put({ x: 10, y: 25 }, "door");
  ground.fill({ x: 41, y: LIBRARY_EAST.y, width: 2, height: 1 }, "road");
  ground.put(LIBRARY_EAST, "door");
  ground.put(LIBRARY_DOOR, "door");
  for (const { tile } of MARKET_DOORS) ground.put(tile, "door");
  ground.put(ARENA_DOOR, "door");
  ground.put(OFFICE_DOOR, "door");
  ground.fill(PIER, "pier");
  for (const grove of GROVES) ground.fill(grove, "tree");
  // 町の外へ出ないよう、海でない端に木を並べる。
  for (let x = 0; x < TOWN_W; x++) ground.put({ x, y: 0 }, "tree");
  for (let y = 0; y < 27; y++) {
    ground.put({ x: 0, y }, "tree");
    ground.put({ x: TOWN_W - 1, y }, "tree");
  }
  for (let y = 29; y < SEA_TOP - 2; y++) ground.put({ x: TOWN_W - 1, y }, "tree");
  // 岬の先の磯。
  for (const tile of [
    { x: 41, y: 46 },
    { x: 48, y: 44 },
  ]) {
    ground.put(tile, "rock");
  }
  return ground;
}

function paintLibrary(): Ground {
  const ground = new Ground(16, 11, "floor");
  ground.fill({ x: 0, y: 0, width: 16, height: 2 }, "wall");
  // 本棚と閲覧机。椅子と敷物の上は歩ける。
  for (const y of [4, 7]) for (const x of [1, 12])
    ground.fill({ x, y, width: 3, height: 1 }, "counter");
  for (const y of [5, 8]) ground.fill({ x: 6, y, width: 4, height: 1 }, "counter");
  // はしご、地球儀、書見台、鉢
  for (const [x, y] of [[3, 2], [12, 2], [5, 3], [10, 3], [7, 3], [8, 3], [0, 10], [15, 10]] as const)
    ground.put({ x, y }, "counter");
  ground.put({ x: 8, y: 10 }, "door");
  ground.put({ x: 15, y: 6 }, "door");
  return ground;
}

function paintMarket(): Ground {
  const ground = new Ground(16, 9, "floor");
  ground.fill({ x: 0, y: 0, width: 16, height: 1 }, "wall");
  // 売り台と柱、奥のカウンター、中央の天秤、左右の交易品。
  for (const [x, y, width, height] of [
    [0, 1, 6, 2], [10, 1, 6, 2], [7, 2, 2, 1], [6, 5, 4, 2],
    [1, 4, 3, 2], [12, 4, 3, 2], [1, 7, 2, 1], [12, 7, 4, 1],
  ] as const) ground.fill({ x, y, width, height }, "counter");
  for (const { exit } of MARKET_DOORS) ground.put(exit, "door");
  return ground;
}

function paintTavern(): Ground {
  const ground = new Ground(22, 15, "floor");
  ground.fill({ x: 0, y: 0, width: 22, height: 2 }, "wall");
  // ピアノと椅子、カウンターと腰かけ、植木
  ground.fill({ x: 7, y: 2, width: 3, height: 3 }, "counter");
  ground.fill({ x: 12, y: 2, width: 10, height: 2 }, "counter");
  for (const [x,y] of [...tables, [6,3], [12,4], [13,4], [14,4], [15,4], [16,4], [18,4], [19,4], [20,4], [0,13], [21,6]] as const)
    ground.put({ x, y }, "counter");
  ground.put({ x: 11, y: 14 }, "door");
  return ground;
}

function paintOffice(): Ground {
  const ground = new Ground(OFFICE_W, OFFICE_H, "wall");
  ground.fill({ x: 1, y: 1, width: OFFICE_W - 2, height: OFFICE_H - 2 }, "floor");
  ground.fill(OFFICE_COUNTER, "counter");
  ground.put(OFFICE_EXIT, "door");
  return ground;
}

function shade([r, g, b]: Rgb, factor: number): Rgb {
  const channel = (value: number) => Math.min(255, Math.round(value * factor));
  return [channel(r), channel(g), channel(b)];
}

// タイルの絵。右と下の 1 px を少し暗くして、マスの境目を見せるものがある。
function pixel(kind: Kind, px: number, py: number): Rgb {
  const base = KINDS[kind].color;
  const edge = px === TILE - 1 || py === TILE - 1;
  switch (kind) {
    // 横に流れる波。行ごとに少しずらす。
    case "sea": {
      const wave = (py + Math.floor(px / 8) * 3) % 16 === 0 && px % 8 < 5;
      return shade(base, wave ? 1.35 : (px * 3 + py * 7) % 31 === 0 ? 1.12 : 1);
    }
    case "sand":
      return shade(base, (px * 7 + py * 5) % 17 === 0 ? 0.88 : (px * 3 + py * 11) % 23 === 0 ? 1.05 : 1);
    // 横に並べた板。板の継ぎ目と、釘。
    case "pier": {
      const seam = py % 8 === 7;
      const nail = py % 8 === 3 && (px === 4 || px === 27);
      const joint = (px + (Math.floor(py / 8) % 2) * 16) % 32 === 0;
      return shade(base, seam || joint ? 0.72 : nail ? 0.55 : (px * 5 + py) % 13 === 0 ? 0.92 : 1);
    }
    // 1 マスに石を 1 枚置く。石の継ぎ目がマスの境目になる。
    case "plaza":
      return shade(base, px >= TILE - 2 || py >= TILE - 2 ? 0.82 : px < 2 || py < 2 ? 1.06 : 1);
    // 小さな石を互い違いに敷いた道。
    case "road": {
      const row = Math.floor(py / 8);
      const gap = py % 8 === 7 || (px + (row % 2) * 4) % 8 === 7;
      return shade(base, gap ? 0.84 : (px + py) % 8 < 2 ? 1.05 : 1);
    }
    case "grass":
      return shade(base, edge ? 0.94 : (px * 7 + py * 13) % 29 === 0 ? 0.8 : 1);
    // 手前に落ちる縁。
    case "cliff":
      return shade(base, py >= TILE - 6 ? 0.7 : (px * 7 + py * 13) % 29 === 0 ? 0.82 : 1);
    case "stairs":
      return shade(base, py % 8 === 7 ? 0.74 : py % 8 === 0 ? 1.08 : 1);
    case "hill":
      return shade(base, (px * 7 + py * 13) % 29 === 0 ? 0.82 : (px * 11 + py * 3) % 37 === 0 ? 1.12 : 1);
    case "workshop":
    case "lot":
      return shade(base, (px * 5 + py * 9) % 19 === 0 ? 0.8 : (px * 13 + py * 7) % 29 === 0 ? 1.1 : 1);
    // 瓦を横に並べる。
    case "roof": {
      const row = Math.floor(py / 8);
      const curve = py % 8 === 7 || (px + (row % 2) * 4) % 8 === 0;
      return shade(base, curve ? 0.72 : py % 8 < 2 ? 1.12 : 1);
    }
    // 漆喰の壁に、木の柱と、窓。
    case "facade": {
      const beam = px < 3 || py < 3 || py >= TILE - 3;
      const window = px >= 10 && px < 22 && py >= 9 && py < 21;
      if (window) return px === 15 || px === 16 || py === 14 || py === 15 ? [92, 64, 40] : [88, 128, 160];
      return beam ? [104, 70, 44] : shade(base, 1);
    }
    case "door": {
      const frame = px < 4 || px >= TILE - 4 || py < 4;
      const knob = px >= 22 && px < 25 && py >= 17 && py < 20;
      if (knob) return [236, 200, 96];
      return frame ? [70, 46, 28] : shade(base, px % 8 === 0 ? 0.8 : 1);
    }
    case "wall": {
      const mortar = py % 8 === 7 || (px + (Math.floor(py / 8) % 2) * 8) % 16 === 15;
      return shade(base, py < 6 ? 1.35 : mortar ? 0.8 : 1);
    }
    case "floor":
      return shade(base, py % 8 === 7 ? 0.8 : edge ? 0.9 : 1);
    case "counter":
      return shade(base, py < 8 ? 1.4 : py % 8 === 7 ? 0.8 : 1);
    case "tree": {
      const d = Math.hypot(px - 15.5, py - 15.5);
      return d < 13 ? shade(base, d < 7 ? 1.2 : 1) : shade(KINDS.grass.color, 0.85);
    }
    case "rock": {
      const d = Math.hypot((px - 15.5) * 0.9, py - 17);
      return d < 12 ? shade(base, d < 5 ? 1.25 : py < 14 ? 1.1 : 1) : shade(KINDS.sand.color, 1);
    }
  }
}

const px = (tiles: number) => tiles * TILE;
// タイルの絵のまわりに、端の色をこの px だけ写して足す。拡大して描くと、となりのタイルの端の色がマスの境目ににじむため。
const EXTRUDE = 1;

type TiledObject = Record<string, unknown>;

function rectObject(id: number, name: string, rect: Rect, properties: readonly TiledObject[] = []): TiledObject {
  return {
    height: px(rect.height),
    id,
    name,
    ...(properties.length > 0 ? { properties } : {}),
    rotation: 0,
    type: "",
    visible: true,
    width: px(rect.width),
    x: px(rect.x),
    y: px(rect.y),
  };
}

function mapJson(spec: MapSpec): string {
  let nextId = 1;
  const regions = spec.regions.flatMap(({ name, bgm, rects }) =>
    rects.map((rect) => rectObject(nextId++, name, rect, [{ name: "bgm", type: "string", value: bgm }])),
  );
  const doors = spec.doors.map(({ name, tile, map, to }) =>
    rectObject(nextId++, name, { ...tile, width: 1, height: 1 }, [
      { name: "toMap", type: "string", value: map },
      { name: "toX", type: "int", value: to.x },
      { name: "toY", type: "int", value: to.y },
    ]),
  );
  const lots = spec.lots.map(({ name, rect, built }) => rectObject(nextId++, name, rect, [{ name: "built", type: "bool", value: built }]));
  const objectLayers: { name: string; objects: TiledObject[] }[] = [{ name: "regions", objects: regions }];
  if (spec.harbor !== undefined) {
    const { spawn, berth, structures } = spec.harbor;
    const points = [
      { height: 0, id: nextId++, name: "spawn", point: true, rotation: 0, type: "", visible: true, width: 0, x: px(spawn.x) + TILE / 2, y: px(spawn.y) + TILE / 2 },
      rectObject(nextId++, "berth", berth),
    ];
    objectLayers.push(
      { name: "points", objects: points },
      { name: "structures", objects: structures.map(({ name, rect }) => rectObject(nextId++, name, rect)) },
      { name: "lots", objects: lots },
    );
  }
  objectLayers.push({ name: "doors", objects: doors });
  const GROUND = "@ground@";
  const map = {
    compressionlevel: -1,
    height: spec.height,
    infinite: false,
    layers: [
      { data: GROUND, height: spec.height, id: 1, name: "ground", opacity: 1, type: "tilelayer", visible: true, width: spec.width, x: 0, y: 0 },
      ...objectLayers.map(({ name, objects }, i) => ({
        draworder: "topdown",
        id: i + 2,
        name,
        objects,
        opacity: 1,
        type: "objectgroup",
        visible: true,
        x: 0,
        y: 0,
      })),
    ],
    nextlayerid: objectLayers.length + 2,
    nextobjectid: nextId,
    orientation: "orthogonal",
    ...(spec.harbor !== undefined ? { properties: [{ name: "layout", type: "int", value: LAYOUT }] } : {}),
    renderorder: "right-down",
    tiledversion: "1.11.2",
    tileheight: TILE,
    tilesets: [
      {
        columns: KIND_NAMES.length,
        firstgid: 1,
        image: "../tiles/placeholder.png",
        imageheight: TILE + EXTRUDE * 2,
        imagewidth: (TILE + EXTRUDE * 2) * KIND_NAMES.length,
        margin: EXTRUDE,
        name: "placeholder",
        spacing: EXTRUDE * 2,
        tilecount: KIND_NAMES.length,
        tileheight: TILE,
        tiles: KIND_NAMES.map((kind, id) => ({
          id,
          properties: [{ name: "walkable", type: "bool", value: KINDS[kind].walkable }],
          type: kind,
        })),
        tilewidth: TILE,
      },
    ],
    tilewidth: TILE,
    type: "map",
    version: "1.10",
    width: spec.width,
  };
  // タイルの並びは、地図の 1 行を 1 行に書く。差分で、どのマスを変えたかが見える。
  const rows = Array.from({ length: spec.height }, (_, y) =>
    spec.ground
      .slice(y * spec.width, (y + 1) * spec.width)
      .map((kind) => KIND_NAMES.indexOf(kind) + 1)
      .join(","),
  );
  return `${JSON.stringify(map, null, 1).replace(`"${GROUND}"`, `[\n${rows.join(",\n")}]`)}\n`;
}

const MAPS: readonly MapSpec[] = [
  {
    id: "town",
    width: TOWN_W,
    height: TOWN_H,
    ground: paintTown().cells,
    regions: TOWN_REGIONS,
    doors: [{ name: "港の案内所", tile: OFFICE_DOOR, map: "harbor-office", to: { x: OFFICE_EXIT.x, y: OFFICE_EXIT.y - 1 } },
      { name: "酒場", tile: { x: 10, y: 25 }, map: "tavern", to: { x: 11, y: 13 } },
      { name: "円形闘技場", tile: ARENA_DOOR, map: "arena", to: { x: 10, y: 19 } },
      { name: "図書館", tile: LIBRARY_DOOR, map: "library", to: { x: 8, y: 9 } },
      { name: "図書館東口", tile: LIBRARY_EAST, map: "library", to: { x: 14, y: 6 } },
      ...MARKET_DOORS.map(({ tile, exit }) => ({ name: "市場・商館", tile, map: "market", to: { x: exit.x, y: exit.y - 1 } }))],
    lots: LOTS,
    harbor: { spawn: SPAWN, berth: BERTH, structures: STRUCTURES },
  },
  {
    id: "belfry",
    width: 9, height: 10,
    ground: [
      "#########",
      "........D",
      ".........",
      "..#######",
      "..#######",
      "..#######",
      "..#######",
      "..#######",
      ".....####",
      "....D####",
    ].flatMap(row => [...row].map(c => c === "#" ? "wall" : c === "D" ? "door" : "floor")),
    regions: [{ name: "鐘楼の中", bgm: "library", rects: [{ x: 0, y: 0, width: 9, height: 10 }] }],
    doors: [
      { name: "外へ", tile: { x: 4, y: 9 }, map: "town", to: { x: 17, y: 19 } },
      { name: "上へ", tile: { x: 8, y: 1 }, map: "belfry-top", to: { x: 0, y: 0 } },
    ],
    lots: [],
  },
  {
    id: "belfry-top",
    width: 1, height: 2, ground: ["floor", "door"],
    regions: [{ name: "鐘楼の上", bgm: "library", rects: [{ x: 0, y: 0, width: 1, height: 2 }] }],
    doors: [{ name: "下へ", tile: { x: 0, y: 1 }, map: "belfry", to: { x: 8, y: 2 } }],
    lots: [],
  },
  {
    id: "arena",
    width: 21, height: 21,
    ground: ARENA.flatMap(row => [...row].map(cell => cell === "W" || cell === " " ? "wall" : cell === "D" ? "door" : "floor")),
    regions: [{ name: "円形闘技場", bgm: "hill", rects: [{ x: 0, y: 0, width: 21, height: 21 }] }],
    doors: [{ name: "外へ", tile: { x: 10, y: 20 }, map: "town", to: { x: ARENA_DOOR.x, y: ARENA_DOOR.y + 1 } }],
    lots: [],
  },
  {
    id: "tavern",
    width: 22, height: 15, ground: paintTavern().cells,
    regions: [{ name: "酒場", bgm: "harbor-office", rects: [{ x: 0, y: 0, width: 22, height: 15 }] }],
    doors: [{ name: "外へ", tile: { x: 11, y: 14 }, map: "town", to: { x: 10, y: 26 } }],
    lots: [],
  },
  {
    id: "harbor-office",
    width: OFFICE_W,
    height: OFFICE_H,
    ground: paintOffice().cells,
    regions: [{ name: "港の案内所", bgm: "harbor-office", rects: [{ x: 0, y: 0, width: OFFICE_W, height: OFFICE_H }] }],
    doors: [{ name: "外へ", tile: OFFICE_EXIT, map: "town", to: { x: OFFICE_DOOR.x, y: OFFICE_DOOR.y + 1 } }],
    lots: [],
  },
  {
    id: "library",
    width: 16, height: 11, ground: paintLibrary().cells,
    regions: [{ name: "図書館", bgm: "library", rects: [{ x: 0, y: 0, width: 16, height: 11 }] }],
    doors: [{ name: "外へ", tile: { x: 8, y: 10 }, map: "town", to: { x: LIBRARY_DOOR.x, y: LIBRARY_DOOR.y + 1 } },
      { name: "東へ", tile: { x: 15, y: 6 }, map: "town", to: { x: LIBRARY_EAST.x + 1, y: LIBRARY_EAST.y } }],
    lots: [],
  },
  {
    id: "market",
    width: 16, height: 9, ground: paintMarket().cells,
    regions: [{ name: "市場・商館", bgm: "market", rects: [{ x: 0, y: 0, width: 16, height: 9 }] }],
    doors: MARKET_DOORS.map(({ tile, exit }) => ({ name: "外へ", tile: exit, map: "town", to: { x: tile.x, y: tile.y + 1 } })),
    lots: [],
  },
];

const root = new URL("../assets/", import.meta.url);
mkdirSync(new URL("maps/", root), { recursive: true });
mkdirSync(new URL("tiles/", root), { recursive: true });
for (const spec of MAPS) writeFileSync(new URL(`maps/${spec.id}.json`, root), mapJson(spec));
const clampTile = (v: number) => Math.min(Math.max(v, 0), TILE - 1);
writeFileSync(
  new URL("tiles/placeholder.png", root),
  png((TILE + EXTRUDE * 2) * KIND_NAMES.length, TILE + EXTRUDE * 2, (x, y) => {
    const cell = Math.floor(x / (TILE + EXTRUDE * 2));
    const kind = KIND_NAMES[cell] ?? "grass";
    return pixel(kind, clampTile(x - cell * (TILE + EXTRUDE * 2) - EXTRUDE), clampTile(y - EXTRUDE));
  }),
);
console.log(`assets/maps/ に ${MAPS.map((spec) => `${spec.id}.json`).join("・")} を、assets/tiles/placeholder.png を書いた`);
