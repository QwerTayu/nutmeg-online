import { WORLD_SCALE } from "@nutmeg/shared";
import { Grid, hash } from "../voxel/grid";
import type { RoomOrder } from "./pack";
import { loose, put, type Part, type RoomPlan, type Screen } from "./rooms";

// 床の格子と同じ範囲。右端と手前の端は含まない。
type Rect = { x0: number; x1: number; z0: number; z1: number };
const finishes = {
  office: ["lime", "timber:1.5"],
  library: ["timber", "gold:1"],
  market: ["lime", "timber:1"],
  wood: ["timber", "timber:0.75"],
} as const;

function spans(plan: RoomPlan, shop: boolean): Rect[] {
  const rects = plan.parts.flatMap(part => part.pieces.flatMap(({ floor, grid, at }) =>
    floor ? at.map(([x, , z]) => ({ x0: x, x1: x + grid.size[0], z0: z, z1: z + grid.size[2] })) : []));
  if (!shop) return rects;
  // 工房の作業場と店先は、仕切りの中心（床の境から半マス）で梁の向きを分ける。
  // 作業場の奥にある細い床の縁は、仕切りからはみ出す分だけ板でふさぐ。
  const [bench, store, edge] = rects;
  if (!bench || !store) throw new Error("工房の作業場と店先の床がありません");
  const split = bench.x1 + Math.round(WORLD_SCALE.voxelsPerTile / 2);
  bench.x1 = store.x0 = split;
  if (edge) edge.x0 = split;
  return rects;
}

// 斜め上から中を見通せるように低くした仕切りが、工房の外周にもかかっている。
// 外に面した所だけ、仕切りの裏に天井まで届く板を当てる。窓と部屋どうしの通路はふさがない。
function closeWorkshop(part: Part, edge: Rect | undefined, walls: Screen[], height: number): void {
  const panel = (x0: number, z0: number, x1: number, z1: number) => {
    const g = new Grid(x0, 0, z0, x1 - 1, height - 1, z1 - 1);
    g.box(x0, 0, z0, x1 - 1, height - 1, z1 - 1, "timber:1.5");
    put(part, g, 0, 0, 0);
  };
  if (edge) panel(edge.x1 - 1, edge.z0, edge.x1, edge.z1);
  const north = walls.filter(w => w.inward?.[1] === 1).sort((a, b) => a.from[0] - b.from[0]);
  for (const [i, wall] of north.entries()) {
    const next = north[i + 1];
    if (!next) break;
    const [x, z] = wall.to;
    const end = edge && z !== next.from[1] ? edge.x1 : next.from[0];
    if (end > x) panel(Math.floor(x), z - 1, Math.ceil(end), z);
  }
}

// 工房の店先で、奥の壁から、奥へ渡す梁の端までの幅。入口から見上げたときに、壁の上の看板と、棚のくぼみの天井に、梁がかからない。
const SIGN_CLEAR = 24;

// clear は、奥へ渡す梁を、奥の壁の手前で止める幅。止めた所に、横向きの梁を 1 本渡して受ける。
function boards({ x0, x1, z0, z1 }: Rect, height: number, board: string, beam: string, clear = 0): Grid {
  const g = new Grid(x0, height - 7, z0, x1 - 1, height + 1, z1 - 1);
  // 壁の最上段に板の下端を重ねる。板は目地を含めて 8 幅。
  g.box(x0, height, z0, x1 - 1, height + 1, z1 - 1, (x, _, z) => {
    const shade = (x - x0) % 8 === 0 ? 0.75 : 1.25 + Math.floor(hash(x >> 3, Math.floor(z / 70)) * 3) * 0.25;
    return `${board}:${shade}`;
  });
  // 張り出した敷居や床の縁には梁を渡さない。
  const width = x1 - x0, depth = z1 - z0;
  if (Math.min(width, depth) <= WORLD_SCALE.voxelsPerTile) return g;
  if (clear > 0) g.box(x0, height - 7, z0 + clear, x1 - 1, height - 1, z0 + clear + 6, beam);
  const length = Math.max(width, depth), count = Math.max(2, Math.round(length / 58));
  for (let i = 0; i <= count; i++) {
    // 切り上げて置く。四捨五入だと、酒場の梁の横の面が、暖炉の煙突の面と同じ所に来て、ちらつく。
    const offset = Math.ceil(i * (length - 7) / count), bottom = height - (i === 0 || i === count ? 3 : 7);
    if (width >= depth) g.box(x0 + offset, bottom, z0 + clear, x0 + offset + 6, height - 1, z1 - 1, beam);
    else g.box(x0, bottom, z0 + offset, x1 - 1, height - 1, z0 + offset + 6, beam);
  }
  return g;
}

function lantern(drop: number): Grid {
  const g = new Grid(-4, -12, -4, 4, drop, 4), steel = "steel:0.75";
  g.box(0, 0, 0, 0, drop, 0, steel).box(-4, -1, -4, 4, 0, 4, steel)
    .box(-3, -10, -3, 3, -2, 3, "glow:1.5").box(-4, -12, -4, 4, -11, 4, steel);
  for (const x of [-4, 4]) for (const z of [-4, 4]) g.box(x, -10, z, x, -2, z, steel);
  return g;
}

// 天井の高さ。壁の上の端にそろえる。屋根のない闘技場には天井がない。
export const ceilingHeight = (order: RoomOrder, { parts }: RoomPlan): number | undefined =>
  order === "arena" ? undefined : parts.flatMap(part => part.screens).find(screen => screen.inward)!.height;

export function ceiling(order: RoomOrder, plan: RoomPlan): Part | undefined {
  const height = ceilingHeight(order, plan);
  if (order === "arena" || height === undefined) return undefined;
  const part = loose(), shop = typeof order !== "string";
  const [board, beam] = shop || order === "belfry" || order === "tavern" ? finishes.wood : finishes[order];
  const walls = plan.parts.flatMap(p => p.screens).filter(s => s.inward);
  const rects = spans(plan, shop);
  // 工房では、2 つ目の床が店先と展示室。
  for (const [i, rect] of rects.entries()) put(part, boards(rect, height, board, beam, shop && i === 1 ? SIGN_CLEAR : 0), 0, 0, 0);
  if (shop) closeWorkshop(part, rects[2], walls, height);
  for (const { at: [x, y, z], always, hanger = [x, z] } of plan.glows) {
    if (always || y >= height - 10) continue;
    // 上の笠の下の面が、梁の下の面（height - 7）と同じ高さに来ると、ちらつく。笠を梁の下に出す。
    const top = Math.min(Math.max(y, 56), height - 8);
    put(part, lantern(height - top), Math.round(hanger[0]), top, Math.round(hanger[1]));
  }
  return part;
}
