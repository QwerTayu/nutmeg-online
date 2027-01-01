import { type Lot, OUTDOOR, TOWN, type Tile, type TownMap, WORLD_SCALE, type Workshop, clear, holds, isWestWorkshop, mapOf, withBuildings } from "@nutmeg/shared";
import { Vector3 } from "three";
import { describe, expect, test } from "vitest";
import type { Grid, Placement } from "../voxel/grid";
import { type WorkshopStyle, mirrored, site, siteBoard, workshop } from "./buildings";
import { SIZE, TILES, feetAt, floorAt } from "./relief";
import { DOOR_STOP, nearOf } from "../eyes3d/eyes";
import { EYE_HEIGHT } from "../view3d";
import { BOATS, BUNTING, BUNTINGS, GULLS, HOUSES, TREES, BOARD, BUILDINGS, TOWER, centerOf, plotOf, scattered } from "./places";
import { matrixOf } from "./scatter";
import { blockedAt, type PackedShape } from "./shape";
import { gridsOf, JOBS, type Recipe } from "./shapes";

const TILE = WORLD_SCALE.voxelsPerTile;
// 人の体が通る高さ。足首より低い物（縄・縁石）は、またいで通る。
const ANKLE = 5, HEAD = 34;
// 体の芯の半幅（ボクセル）。体の端が、道ばたの鉢などに少し触れるのは許す。
const CORE = 4;

function gridOf(recipe: Recipe): Grid {
  const grid = gridsOf(recipe);
  if (Array.isArray(grid)) throw new Error("単独の格子ではない");
  return grid;
}

// 町を真上から見て、そこに立つ人の体の高さに物があるところ。1 ボクセルに 1 つ。花と葉は、分けて通るので数えない。
class Plan {
  readonly taken = new Uint8Array(SIZE * SIZE);
  put({ min, size: [w, , d], data, names }: Grid, places: readonly Placement[]): void {
    const solid: Vector3[] = [], at = new Vector3();
    data.forEach((id, i) => {
      if (id && !names[id]!.startsWith("grass")) solid.push(new Vector3(min[0] + (i % w) + 0.5, min[1] + Math.floor(i / (w * d)) + 0.5, min[2] + (Math.floor(i / w) % d) + 0.5));
    });
    for (const matrix of places.map(matrixOf)) for (const voxel of solid) {
      const { x, y, z } = at.copy(voxel).applyMatrix4(matrix);
      const up = y - floorAt(x, z);
      if (up > ANKLE && up < HEAD && x >= 0 && z >= 0 && x < SIZE && z < SIZE) this.taken[Math.floor(z) * SIZE + Math.floor(x)] = 1;
    }
  }
  // 体が a のマスの真ん中から b のマスの真ん中まで歩くとき、物に当たるか。
  hits(a: Tile, b: Tile): boolean {
    const low = (n: number) => Math.ceil((n + 0.5) * TILE - CORE), high = (n: number) => Math.floor((n + 0.5) * TILE + CORE);
    for (let z = low(a.y); z < high(b.y); z++) for (let x = low(a.x); x < high(b.x); x++) if (this.taken[z * SIZE + x]) return true;
    return false;
  }
}
// マスを押して歩く道（となりのマスの真ん中どうしを結ぶ線）のうち、物に当たるところ。扉のマスは、建物の中へ入っていくので除く。
function blocked(plan: Plan, map: TownMap): string[] {
  const out: string[] = [], open = (tile: Tile) => map.walkable(tile) && !map.doors.some(door => door.tile.x === tile.x && door.tile.y === tile.y);
  for (let y = 0; y < TILES; y++) for (let x = 0; x < TILES; x++) for (const b of [{ x: x + 1, y }, { x, y: y + 1 }]) {
    if (open({ x, y }) && open(b) && plan.hits({ x, y }, b)) out.push(`${x},${y} → ${b.x},${b.y}`);
  }
  return out;
}
// 9 つの区画に 1 つずつ。店と作業小屋を交互に、いちばん造りの凝った 3 段で。
const shops = Array.from({ length: 9 }, (_, i): Workshop => ({ plot: i + 1, name: "見本", kind: i % 2 ? "TM" : "PJ", color: "#2f8f83", members: 3, stage: 3, progress: 0, built: 20 }));
const styleOf = (shop: Workshop): WorkshopStyle => ({ kind: shop.kind === "PJ" ? "shop" : "shed", level: shop.stage, mat: "ochre", seed: shop.plot });
const workshopAt = (lot: Lot, style: WorkshopStyle): Grid => (isWestWorkshop(lot) ? mirrored(workshop(style)) : workshop(style));

describe("町に置いた物", () => {
  test.each([["工房の建つ前", TOWN], ["工房が 9 つ建ったあと", withBuildings(TOWN, 0, shops)]])("歩く道をふさがない: %s", (_, town) => {
    const plan = new Plan(), map = mapOf(town, OUTDOOR.id);
    for (const { recipe, at } of scattered()) if (recipe[0] !== "flowers") plan.put(gridOf(recipe), at);
    for (const [recipe, [x, z]] of [[["board"], BOARD], [["belfry", 0], TOWER], [["belfry", 5], TOWER]] as const) plan.put(gridOf(recipe), [[x, 0, z]]);
    for (const lot of map.lots) {
      const [x, z] = centerOf(lot), shop = shops.find(({ plot }) => plot === plotOf(lot));
      const grids = !lot.built ? [site(lot.width, lot.height), siteBoard(lot.width, lot.height)] : [shop === undefined ? gridsOf(BUILDINGS[lot.name]!) : workshopAt(lot, styleOf(shop))];
      for (const grid of grids) {
        if (Array.isArray(grid)) {
          for (const [part, dx = 0, dy = 0, dz = 0, turn = 0] of grid) plan.put(part, [[x + dx, floorAt(x, z) + dy, z + dz, turn]]);
        } else plan.put(grid, [[x, floorAt(x, z), z]]);
      }
    }
    expect(blocked(plan, map)).toEqual([]);
  });

  test("建っている区画には、どれも建物の形がある", () => {
    expect(OUTDOOR.lots.filter(lot => lot.built).map(lot => lot.name).sort()).toEqual(Object.keys(BUILDINGS).sort());
  });
});

// 扉のマスの真ん前の壁が、扉か作業場の口としてくぼんでいて、その手前に物がないか。wall は、正面の壁のいちばん手前のボクセルの z。
function expectDoor(grid: Grid, lot: Lot, door: Tile, wall: number): void {
  const [cx] = centerOf(lot), x = Math.round((door.x + 0.5) * TILE - cx), edge = Math.round((lot.height * TILE) / 2);
  // 柱の飾りが 2 ボクセル出ているところがある（案内所）
  for (let u = x - CORE; u < x + CORE; u++) for (let y = ANKLE; y < 26; y++) for (let z = wall + 3; z < edge; z++) expect(grid.get(u, y, z), `${lot.name} の ${u},${y},${z}`).toBe(0);
  const depth = (u: number) => { let z = edge; while (z > wall - 12 && !grid.get(u, 12, z)) z--; return z; };
  for (let u = x - CORE; u < x + CORE; u++) expect(depth(u), `${lot.name} の扉の ${u}`).toBeLessThan(wall);
}
describe("扉のマスの真ん前に、扉がある", () => {
  test.each([["図書館", 61], ["酒場", 60], ["港の案内所", 56]] as const)("%s", (name, front) => {
    const lot = OUTDOOR.lots.find(l => l.name === name)!, door = OUTDOOR.doors.find(({ tile }) => holds(lot, tile))!;
    expectDoor(gridOf(BUILDINGS[name]!), lot, door.tile, front);
  });
  test("図書館の東口は東の壁に取っ手があり、庇と石段が区画に収まる", () => {
    const lot = OUTDOOR.lots.find(l => l.name === "図書館")!;
    const grid = gridOf(BUILDINGS[lot.name]!);
    const east = OUTDOOR.doors.find(d => d.to.map === "library" && d.tile.x === lot.x + lot.width - 1)!;
    const z = (east.tile.y - lot.y - lot.height / 2) * TILE;
    let handles = 0;
    for (let u = z; u < z + TILE; u++) {
      if (grid.names[grid.get(56, 15, u)] === "gold:2") handles++;
      for (let x = lot.width * TILE / 2; x <= 74; x++) for (let h = 0; h <= 54; h++) {
        if (grid.get(x, h, u)) throw new Error(`東口が区画の外にある: ${x},${h},${u}`);
      }
    }
    expect(handles).toBe(2);
  });
  test("工房（店と作業小屋、通りの西と東、どの段も）", () => {
    const map = mapOf(withBuildings(TOWN, 0, shops), OUTDOOR.id), lots = map.lots.filter(lot => plotOf(lot) !== null);
    expect(new Set(lots.map(isWestWorkshop)).size).toBe(2);
    for (const lot of lots) for (const kind of ["shop", "shed"] as const) for (const level of [1, 2, 3]) {
      expectDoor(workshopAt(lot, { kind, level, mat: "ochre", seed: 1 }), lot, map.doors.find(({ tile }) => holds(lot, tile))!.tile, 26);
    }
  });
});

test.each(OUTDOOR.doors.filter(d => d.to.map === "market"))("市場の扉のマスには売り台がなく、正面の扉の取っ手がある", door => {
  const lot = OUTDOOR.lots.find(l => l.name === "市場・商館")!;
  const grid = gridOf(BUILDINGS[lot.name]!);
  const left = (door.tile.x - lot.x - lot.width / 2) * TILE;
  const front = lot.height * TILE / 2;
  let handles = 0;
  for (let x = left; x < left + TILE; x++) {
    for (let z = 0; z < front; z++) if (grid.names[grid.get(x, 15, z)] === "gold:2") handles++;
    for (let z = front - 12; z < front; z++) expect(grid.get(x, 9, z)).toBe(0);
  }
  expect(handles).toBe(2);
});

describe("円形闘技場", () => {
  const lot = OUTDOOR.lots.find(l => l.name === "円形闘技場")!;
  const recipe = BUILDINGS[lot.name]!, [cx, cz] = centerOf(lot);

  test("丘の区画に収まり、扉の中央に立つ半径6、背32の人に当たらない", () => {
    const door = OUTDOOR.doors.find(d => holds(lot, d.tile))!.tile;
    const x = (door.x + 0.5) * TILE - cx, z = (door.y + 0.5) * TILE - cz;
    const pieces = gridsOf(recipe);
    if (!Array.isArray(pieces)) throw new Error("輪を作る格子がない");
    let hits = 0, outside = 0;
    for (const [grid, dx = 0, dy = 0, dz = 0, turn = 0] of pieces) {
      const [w, , d] = grid.size, c = Math.cos(turn), s = Math.sin(turn);
      // 人の中心を部品の座標に戻し、円と各ボクセルの四角の距離を測る。
      const u = (x - dx) * c - (z - dz) * s, v = (x - dx) * s + (z - dz) * c;
      const extent = (Math.abs(c) + Math.abs(s)) / 2;
      grid.data.forEach((id, i) => {
        if (!id) return;
        const a = grid.min[0] + i % w + 0.5, b = grid.min[2] + Math.floor(i / w) % d + 0.5;
        if (Math.abs(dx + c * a + s * b) + extent > lot.width * TILE / 2 ||
            Math.abs(dz - s * a + c * b) + extent > lot.height * TILE / 2) outside++;
        const y = dy + grid.min[1] + Math.floor(i / (w * d));
        // 石畳の上面（高さ1、面の重なりを避けるずれ0.03）から上。
        if (y + 1 > 1.03 && y < 33.03 && Math.hypot(Math.max(0, Math.abs(u - a) - 0.5), Math.max(0, Math.abs(v - b) - 0.5)) < 6) hits++;
      });
    }
    expect(outside).toBe(0);
    expect(hits).toBe(0);
  });

  test("材質ごとにまとめ、壁は視線を遮り、起重機の横の空間は遮らない", () => {
    const { parts, bulk } = JOBS.shape(recipe);
    expect(parts.map(p => p.kind)).toEqual(["solid", "glow", "pane"]);
    expect(bulk.min[1]).toBe(0);
    expect(blockedAt(bulk, new Vector3(0, 20, -110), new Vector3(0, 20, -40))).not.toBeNull();
    expect(blockedAt(bulk, new Vector3(0, 20, -30), new Vector3(0, 20, -10))).toBeNull();
  });
});

// 格子の中を目から進み、初めて正面を向けて当たる面（ボクセルと法線）。目がボクセルの中なら、いったん外へ出るまでの面は裏を向いていて、描かれない。
function faceAhead(grid: Grid, from: Vector3, way: Vector3): string | null {
  const at = from.toArray(), to = way.toArray(), cell = at.map(Math.floor) as [number, number, number];
  const next = to.map((w, k) => (w === 0 ? Infinity : ((w > 0 ? cell[k]! + 1 : cell[k]!) - at[k]!) / w)), delta = to.map(w => Math.abs(1 / w));
  let solid = grid.get(...cell) !== 0;
  for (let i = 0; i < 900; i++) {
    const axis = next.indexOf(Math.min(...next));
    cell[axis]! += Math.sign(to[axis]!);
    next[axis]! += delta[axis]!;
    if (cell[1] < grid.min[1]) return null;
    const now = grid.get(...cell) !== 0;
    if (now && !solid) return `${cell.join()} ${[0, 1, 2].map(k => (k === axis ? -Math.sign(to[k]!) : 0)).join()}`;
    solid = now;
  }
  return null;
}
function unitFaces({ parts }: PackedShape, out = new Set<string>()): Set<string> {
  for (const { position, normal, index } of parts) for (let k = 0; k < index.length; k += 6) {
    const corners = [0, 1, 2, 5].map(i => index[k + i]! * 4), n = [0, 1, 2].map(axis => Math.sign(normal[corners[0]! + axis]!));
    const [xs, ys, zs] = [0, 1, 2].map(axis => {
      const all = corners.map(at => position[at + axis]!), low = Math.min(...all);
      return n[axis] ? [n[axis]! > 0 ? low - 1 : low] : Array.from({ length: Math.max(...all) - low }, (_, i) => low + i);
    }) as [number[], number[], number[]];
    for (const x of xs) for (const y of ys) for (const z of zs) out.add(`${x},${y},${z} ${n.join()}`);
  }
  return out;
}
test.each(Object.entries(BUILDINGS).filter(([, [kind]]) => kind !== "arena"))("%s は、歩ける所のどこから見ても抜けがなく、地面にふさがれた内側は作らない", (name, recipe) => {
  const grid = gridOf(recipe), lot = OUTDOOR.lots.find(l => l.name === name)!, [cx, cz] = centerOf(lot), base = floorAt(cx, cz);
  const rest = JOBS.shape(recipe, true), faces = unitFaces(rest, unitFaces(JOBS.shape(recipe)));
  const map = mapOf(TOWN, OUTDOOR.id), doors = map.doors.map(door => door.tile), eyes: Vector3[] = [];
  // 歩ける所の目の場所。1/4 マスごとに、扉のマスの中（くぼみ・アーチ・軒下）は 1/8 マスごとに見る。
  for (let y = lot.y - 3; y <= lot.y + lot.height + 2; y += 1 / 8) for (let x = lot.x - 3; x <= lot.x + lot.width + 2; x += 1 / 8) {
    const spot = { x, y }, door = doors.find(tile => Math.abs(tile.x - x) <= 0.5 && Math.abs(tile.y - y) <= 0.5);
    if (!clear(map, spot) || (!door && (x % 0.25 || y % 0.25))) continue;
    // 扉のマスでは、真ん中に着くと中へ移る。斜めに歩いても、目は DOOR_STOP の √2 分の 1 より手前で止まる。
    const deep = door && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) =>
      !map.walkable({ x: door.x + dx!, y: door.y + dy! }) && ((x - door.x) * dx! + (y - door.y) * dy!) * TILE > -DOOR_STOP / Math.SQRT2);
    if (!deep) eyes.push(feetAt(map.id, spot).sub(new Vector3(cx, base - EYE_HEIGHT, cz)));
  }
  const missing = new Set<string>();
  let hits = 0;
  const way = new Vector3();
  eyes.forEach((eye, i) => {
    for (let k = 0; k < 120; k++) {
      // 全部の向きへ、むらなく。見上げる限度と見下ろす限度（0.7 と 0.9）に、画角の半分を足した範囲。
      const up = 1 - (k + 0.5) / 60, turn = k * 2.399963 + i;
      way.set(Math.cos(turn) * Math.sqrt(1 - up * up), up, Math.sin(turn) * Math.sqrt(1 - up * up));
      // 近い面より手前は描かれない。画面の隅では、真ん中の 1.66 倍（横長の画面）まで離れる。
      for (const near of [nearOf(1), nearOf(1) * 1.66]) {
        const face = faceAhead(grid, eye.clone().addScaledVector(way, near), way);
        if (face === null) continue;
        hits++;
        if (!faces.has(face)) missing.add(face);
      }
    }
  });
  expect(hits).toBeGreaterThan(5000);
  expect([...missing]).toEqual([]);
  // 内側を作ると、どの建物も 12,000 を超える。
  expect(rest.faces).toBeLessThan(7500);
}, 60_000);

test("町で地面から目より高く浮く格子には最下段の下面がある", () => {
  function check(grid: Grid, height: number, shape: () => PackedShape, scale = 1, offset = 0) {
    if (height + grid.min[1] * scale <= EYE_HEIGHT) return;
    const cells = grid.data.subarray(0, grid.size[0] * grid.size[2]);
    if (!cells.some(Boolean)) return;
    expect(shape().parts.some(({ normal, position }) =>
      normal.some((v, i) => i % 4 === 1 && v < 0 && position[i] === grid.min[1] + offset)), grid.size.join("x")).toBe(true);
  }
  for (const { recipe, at } of scattered()) {
    const grid = gridOf(recipe);
    for (const [x, y, z, , scale = 1] of at) {
      check(grid, y - floorAt(x, z), () => JOBS.around(recipe).near, scale);
    }
  }
  const recipes: Recipe[] = [
    ...Object.values(BUILDINGS), ["board"], ["caravel"], ...BOATS.map(([kind]) => ["boat", kind] as const),
    ...HOUSES.map((mat, i) => ["farHouse", mat, i] as const), ...TREES.map(i => ["farTree", i] as const),
  ];
  for (let stage = 0; stage <= 5; stage++) recipes.push(["belfry", stage]);
  for (const recipe of recipes) {
    const grids = gridsOf(recipe);
    if (Array.isArray(grids)) {
      for (const [grid, , y = 0] of grids) check(grid, y, () => JOBS.shape(recipe, true), 1, y);
    } else check(grids, 0, () => JOBS.shape(recipe, true));
  }
  for (const shop of shops) check(workshop(styleOf(shop)), 0, () => JOBS.workshop(styleOf(shop), shop.color, false, true));
  for (const lot of OUTDOOR.lots) if (!lot.built) {
    for (const grid of [site(lot.width, lot.height), siteBoard(lot.width, lot.height)]) check(grid, 0, () => JOBS.site(lot.width, lot.height, true));
  }
  const flags = ["bunting", BUNTING.length, BUNTING.sag] as const;
  for (const { at: [, y] } of BUNTINGS) check(gridOf(flags), y, () => JOBS.shape(flags, true, y));
  for (const up of [true, false]) {
    const bird = ["gull", up] as const;
    for (const [, , , y] of GULLS) check(gridOf(bird), y, () => JOBS.shape(bird));
  }
}, 60000);
