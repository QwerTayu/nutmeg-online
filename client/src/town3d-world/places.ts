import { OUTDOOR, WORLD_SCALE, type Lot, type TileRect, TOWN } from "@nutmeg/shared";
import { type Placement, hash } from "../voxel/grid";
import { WATER, hillEdges, shoreEdges } from "./land";
import { HILL_ROWS, STAIRS, TILES, floorAt, kindAt, levelAt } from "./relief";
import type { Recipe } from "./shapes";

// 町に置く物と、その場所。見本（docs/design/voxel/src/world.js の world）の配置を、今の地図に合わせたもの。
// 歩けるマスをふさがないように、見本から次のところを変えた（places.test.ts が確かめる）。
// - 街灯は、マスの真ん中でなく、4 つのマスの角に立てる。
// - 生け垣と市場の屋台は、歩けるマスにあるので置かない。桟橋の荷は、桟橋のわきの海に台を渡して置く（harbor.ts の jetty）。
// - 道しるべは、腕が人の頭の高さに張り出すので、モニターの敷地の空きに立てる。

const TILE = WORLD_SCALE.voxelsPerTile;
// マスの数（小数も使う）で書いた場所を、ボクセルにする。整数はマスの左上の角。高さを書かなければ、地面の上。
const at = (x: number, y: number, height = floorAt(x * TILE, y * TILE), turn = 0, scale = 1): Placement => [x * TILE, height, y * TILE, turn, scale];
// マスの四角の真ん中。
export const centerOf = ({ x, y, width, height }: TileRect): readonly [x: number, z: number] => [(x + width / 2) * TILE, (y + height / 2) * TILE];

// 建っている建物の作り方。town.json の区画の名前で引く。工房は、ギルドから作る（world.ts）。
export const BUILDINGS: Readonly<Record<string, Recipe>> = {
  "円形闘技場": ["arena"], "酒場": ["tavern"], "港の案内所": ["office"],
  "図書館": ["library"],
  "市場・商館": ["market"],
};
// 工房の区画の番号。工房の区画でなければ null。
export const plotOf = (lot: Lot): number | null => {
  const plot = /^工房 (\d+)$/.exec(lot.name)?.[1];
  return plot === undefined ? null : Number(plot);
};
export const TOWER = centerOf(TOWN.structures.tower);
export const BOARD = centerOf(TOWN.structures.monitor);
// 船の泊まるところの真ん中。
export const BERTH = centerOf(TOWN.berth);

type Scattered = {
  readonly recipe: Recipe;
  readonly at: readonly Placement[];
  // 影の絵に入れるか。
  readonly shadow?: boolean;
  // 自分を隠したら、半透明にするか。人の背より低い物と細い物は、しない。
  readonly veil?: boolean;
  // 自分を隠したら、丸く穴を開けるか（cutaway.ts）。丘の壁と、丘に生えた花。
  readonly cut?: boolean;
};

const everyTile = (use: (x: number, y: number, kind: string) => void) => {
  for (let y = 0; y < TILES; y++) for (let x = 0; x < TILES; x++) use(x, y, kindAt(x, y)!);
};
function trees(): Scattered[] {
  // 木の種類は、場所で決める
  const kinds: Placement[][] = [[], [], [], []];
  everyTile((x, y, kind) => {
    if (kind !== "tree") return;
    const r = hash(x, y, 61);
    kinds[r < 0.34 ? 2 : r < 0.6 ? 0 : r < 0.82 ? 1 : 3]!.push(at(x + 0.5, y + 0.5, levelAt(y), r * 40, 0.85 + hash(x, y, 62) * 0.35));
  });
  const recipes: readonly Recipe[] = [["tree", 0], ["tree", 1], ["cypress"], ["tree", 4]];
  return recipes.map((recipe, i) => ({ recipe, at: kinds[i]!, veil: true }));
}
function beds(): Scattered[] {
  const kinds: Placement[][] = [[], [], []];
  everyTile((x, y, kind) => {
    if ((kind === "grass" || kind === "hill") && hash(x, y, 63) > 0.72) kinds[Math.floor(hash(x, y, 64) * 3)]!.push([(x + 0.5) * TILE + 4, levelAt(y), (y + 0.5) * TILE, hash(x, y, 65) * 6, 1]);
  });
  return ([0, 1, 3] as const).map((seed, i) => ({ recipe: ["flowers", seed], at: kinds[i]!, shadow: false, cut: true }));
}
function rocks(): Scattered {
  const list: Placement[] = [at(40.9, 47.7, WATER - 4, 1, 1.6), at(42, 48.9, WATER - 4, 3, 1.2), at(48.6, 47.8, WATER - 5, 2, 1.7), at(47.6, 48.8, WATER - 3, 5, 1.1)];
  // 岩のマスには、マスに収まる大きさで置く
  everyTile((x, y, kind) => { if (kind === "rock") list.push(at(x + 0.5, y + 0.5, 0, hash(x, y, 61) * 6, 0.6)); });
  return { recipe: ["crag"], at: list };
}

// 街灯。灯りの高さは 47、てっぺんは 61。FOOT は、丘の壁に寄せて立てる線。
const FOOT = HILL_ROWS + 0.15;
const LAMPS: readonly (readonly [number, number])[] = [
  [14, 20], [34, 20], [14, 27], [34, 27], [20, 27], [28, 27], [25.5, FOOT], [28.5, FOOT], [6, 29], [13, 29], [11, 36], [43, 17], [43, 22], [43, 29], [43, 34], [43, 42],
  [23, 30], [23, 36], [32, 38], [23, 38], [20, 36], [37, 38], [37, FOOT], [12, FOOT], [31, FOOT],
];
// 酒場・港の案内所・図書館の、扉のわきの灯り。[区画の名前, 区画の真ん中から東へ, 高さ, 南へ]。壁の灯り（buildings.ts と library.ts の lantern）のすぐ手前。
const DOOR_LAMPS = [
  ["酒場", 25, 30, 66], ["酒場", -9, 26, 66], ["港の案内所", -24, 29, 62], ["港の案内所", 1, 29, 62],
  ["図書館", -6, 28, 67], ["図書館", 30, 28, 67], ["図書館", 65, 28, -30], ["図書館", 65, 28, 6],
] as const;
// 夜に光をにじませる灯りの真ん中（lamplight.ts）。
export const LIGHTS: readonly (readonly [x: number, y: number, z: number])[] = [
  ...LAMPS.map(([x, y]) => [x * TILE, floorAt(x * TILE, y * TILE) + 47, y * TILE] as const),
  ...DOOR_LAMPS.map(([name, x, y, z]) => {
    const [cx, cz] = centerOf(OUTDOOR.lots.find(lot => lot.name === name)!);
    return [cx + x, y, cz + z] as const;
  }),
];
// 丘の縁の生け垣の、左の端。どれも 2 マスの長さ。
const HEDGES: readonly number[] = [21, 23, 29, 31.2];
// 縞の杭。赤と青を交互に
const POLES: readonly (readonly [number, number])[] = [[11.2, 35.6], [14.2, 35.6], [17.2, 35.6], [12.6, 38.4], [15.8, 38.4], [10.6, 38.4], [21.8, 45], [27, 45.2], [33, 45.2]];
const poles = (odd: number) => POLES.filter((_, i) => i % 2 === odd).map(([x, y]) => at(x, y, -28));
// 桟橋のわきの、荷の台の真ん中
const JETTY = [17.8, 38.95] as const;

export function scattered(): Scattered[] {
  const edges = shoreEdges(), [bare, ivy, blossom] = hillEdges();
  return [
    { recipe: ["hillWall", 0], at: bare, cut: true },
    { recipe: ["hillWall", 1], at: ivy, cut: true },
    { recipe: ["hillWall", 2], at: blossom, cut: true },
    { recipe: ["stairs"], at: [at(STAIRS.x, STAIRS.y, 0)] },
    { recipe: ["hedge", 46], at: HEDGES.map(x => at(x, HILL_ROWS - 0.6)), veil: true },
    { recipe: ["quay"], at: edges.quay, shadow: false },
    { recipe: ["beach"], at: edges.beach, shadow: false },
    { recipe: ["pierEdge"], at: edges.pier },
    ...trees(),
    { recipe: ["lamp"], at: LAMPS.map(([x, y]) => at(x, y)) },
    ...beds(),
    rocks(),
    { recipe: ["pole", "red"], at: poles(0) },
    { recipe: ["pole", "sea"], at: poles(1) },
    { recipe: ["jetty"], at: [at(...JETTY)] },
    { recipe: ["cargo", 0], at: [at(JETTY[0] - 0.2, JETTY[1])] },
    // 掲示板の敷地の、右の手前の空き
    { recipe: ["sign"], at: [at(23.25, 18.72)] },
  ];
}

// 広場に渡す三角旗。街灯から街灯へ渡す。[左の端, 右の端]
export const BUNTING = { length: 200, sag: 16, height: 56 } as const;
export const BUNTINGS = ([[[14, 27], [20, 27]], [[28, 27], [34, 27]], [[34, 20], [34, 27]], [[14, 20], [14, 27]]] as const).map(([a, b]) => {
  const dx = (b[0] - a[0]) * TILE, dz = (b[1] - a[1]) * TILE;
  return { at: at(a[0], a[1], BUNTING.height, -Math.atan2(dz, dx)), stretch: Math.hypot(dx, dz) / BUNTING.length };
});

// もやってある小舟。[種類, 場所]
export const BOATS: readonly (readonly [kind: 0 | 1 | 2 | 3, at: Placement])[] = ([
  [12.4, 33.6, 0.5, 0], [15.2, 34.3, 0.2, 1], [17.6, 34, -0.3, 2], [13.6, 40.6, 1.4, 3], [17.4, 42.6, -0.5, 1], [4.4, 32.2, 0.9, 0], [22.6, 46.3, 1.3, 1], [31.6, 46.4, 1.7, 3], [3.5, 43, 0.7, 1],
] as const).map(([x, y, turn, kind]) => [kind, at(x, y, WATER - 4, turn)]);

// 丘の家と木。outskirts の並び順にくり返す。見晴らし台から見える下面も同じ順に置く。
export const HOUSES = ["rose", "ochre", "mist", "lime"] as const;
export const TREES = [0, 1] as const;

// 煙突の煙の出るところ。酒場の煙突の上
const tavern = centerOf(OUTDOOR.lots.find(lot => lot.name === "酒場")!);
export const SMOKE: readonly (readonly [x: number, y: number, z: number])[] = [[tavern[0] + 34, 134, tavern[1] - 36]];
// 鴎の回る円。[真ん中の x, z, 半径, 高さ, 速さ（ラジアン毎秒）]
export const GULLS = Array.from({ length: 9 }, (_, i) => {
  const [x, y] = i < 6 ? [13, 36] : [42, 45];
  return [x * TILE, y * TILE, 90 + hash(i, 1) * 190, 110 + hash(i, 2) * 90, 0.12 + hash(i, 3) * 0.1] as const;
});
