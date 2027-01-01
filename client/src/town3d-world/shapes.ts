import { EYE } from "../lookout3d/turn";
import { scenery } from "../lookout3d/scenery";
import { library } from "./library";
import { market } from "./market";
import { arena } from "./arena";
import { Color } from "three";
import { type Ramp, colorHex } from "@nutmeg/shared";
import { packRoom, roomExtras } from "../rooms3d/pack";
import type { Cull, Grid } from "../voxel/grid";
import { belfry, board, cypress, flowers, hedge, lamp, sign, tree } from "../voxel/pieces";
import { GUILD_PAINT, type WorkshopStyle, mirrored, office, site, siteBoard, tavern, workshop } from "./buildings";
import { boat, bunting, caravel, cargo, crag, distantTree, farHouse, farTree, gull, jetty, pole } from "./harbor";
import { beach, carpet, hillWall, outskirts, pierEdge, quay, shoreline, stairs, turf } from "./land";
import { type GridPiece, type PackedShape, packPieces, type Tint, coarsened, joinShapes, packShape } from "./shape";

// 町と部屋を組み立てる仕事の一覧。どれも、渡した値だけから決まり、Worker とのあいだで写せる値を返す（builder.ts）。

// 置く物の名前ごとの、格子の作り方。
export const GRIDS = {
  arena, tavern, office, board, belfry, tree, cypress, lamp, sign, flowers,
  library, market,
  caravel, boat, pole, cargo, gull, bunting, crag, farHouse, farTree, quay, beach, pierEdge, jetty, hillWall, stairs, hedge,
} satisfies Record<string, (...args: never[]) => Grid | GridPiece[]>;
type Grids = typeof GRIDS;
export type GridName = keyof Grids;
// 作り方と、その引数。["belfry", 5] のように書く。
export type Recipe = { [K in GridName]: readonly [K, ...Parameters<Grids[K]>] }[GridName];

// ギルドの色 1 つから、暗い → 明るいの 4 段を作る。3 段目（段 2）が元の色。
export function guildRamp(hex: string): Ramp {
  const base = new Color(hex), dark = new Color(colorHex("ink-deep")), light = new Color(colorHex("cream-light"));
  const mix = (to: Color, by: number) => `#${base.clone().lerp(to, by).getHexString()}`;
  return [mix(dark, 0.62), mix(dark, 0.34), mix(base, 0), mix(light, 0.3)];
}

export function gridsOf([name, ...args]: Recipe): Grid | GridPiece[] {
  return (GRIDS[name] as (...a: unknown[]) => Grid | GridPiece[])(...args);
}

// 丘の壁のうち、地中を向いた石の裏面。上端の張り出しと、壁の手前のツタの面は残す。
const buried: Cull = (_x, z, _nx, _ny, nz) => z === 0 && nz < 0;

// 町の物の形は、最後に rest を渡すと、斜め上から見えないので捨てた面だけを返す（shape.ts の packShape）。
export const JOBS = {
  // 掲示板は、押すとカメラが正面から寄る（client/src/display3d/board-pose.ts）ので、下を向いた面も残す。
  shape: (recipe: Recipe, rest = false, height = 0): PackedShape => {
    const grids = gridsOf(recipe);
    if (Array.isArray(grids)) return packPieces(grids, rest);
    // 鴎は飛ぶ高さによって見上げる。案内所は旗の下端だけ。図書館のドームの下面は内側に隠れる。
    const [kind] = recipe;
    const whole = kind === "office" ? EYE : kind === "board" || kind === "gull";
    return packShape(grids, {}, whole, undefined, rest, height);
  },
  // たくさん置く物の、自分の目線で見る形。近くでは、斜め上から見えない面も合わせた形にし、遠くの木は粗い形にする。粗い形は、coarse 倍に広げて置く。
  around: (recipe: Recipe): { readonly near: PackedShape; readonly far: PackedShape | null; readonly coarse: number } => {
    const grid = gridsOf(recipe);
    if (Array.isArray(grid)) throw new Error(`たくさん置けない形: ${recipe[0]}`);
    const near = packShape(grid, {}, false, recipe[0] === "hillWall" ? buried : undefined, "all");
    // 町の木は葉の塊に合わせて 4 倍。丘の木は元の格子が小さく、まとめると幹が消えるので専用の形にする。
    const far = (from: Grid) => packShape(from, {}, false, undefined, "far");
    switch (recipe[0]) {
      case "farTree": return { near, far: far(distantTree(recipe[1])), coarse: 1 };
      case "tree":
      case "cypress": return { near, far: far(coarsened(grid, 4)), coarse: 4 };
      default: return { near, far: null, coarse: 1 };
    }
  },
  // west なら左右を裏返す（扉のマスが右に寄る工房）。
  workshop: (style: WorkshopStyle, guild: string, west: boolean, rest = false): PackedShape => {
    const grid = workshop(style), tint: Tint = { [GUILD_PAINT]: guildRamp(guild) };
    return packShape(west ? mirrored(grid) : grid, tint, false, undefined, rest);
  },
  // 建設予定地。幅と奥行きはマスの数。
  site: (width: number, depth: number, rest = false): PackedShape =>
    joinShapes(...([siteBoard(width, depth), site(width, depth)].map(grid => packShape(grid, {}, false, undefined, rest)) as [PackedShape, PackedShape])),
  scenery, carpet, turf, shoreline, outskirts,
  // 建物の中（client/src/rooms3d/）。
  room: packRoom,
  roomExtras,
};
export type Jobs = typeof JOBS;
export type JobName = keyof Jobs;
export type Job = { [K in JobName]: readonly [K, ...Parameters<Jobs[K]>] }[JobName];
export const work = ([name, ...args]: Job): unknown => (JOBS[name] as (...a: unknown[]) => unknown)(...args);
