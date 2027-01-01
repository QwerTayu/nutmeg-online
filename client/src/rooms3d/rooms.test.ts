import { belfry } from "./belfry";
import { library } from "./library";
import { roomLevels, TOWN, type TownMap, type Workshop, WORLD_SCALE, clear, mapOf, withBuildings, workshopId } from "@nutmeg/shared";
import { Triangle, Vector3 } from "three";
import { describe, expect, test, vi } from "vitest";
import { feetAt } from "../town3d-world/relief";
import { EYE_HEIGHT, VOXELS, cameraDistance, cameraOffset } from "../view3d";
import { library as libraryOutside } from "../town3d-world/library";
import { market as marketOutside } from "../town3d-world/market";
import { Grid } from "../voxel/grid";
import { market } from "./market";
import { ceiling } from "./ceiling";
import { packExtras, planOf, type RoomOrder } from "./pack";
import { chair, stool } from "./furniture";
import { lookOf } from "./room";
import { type RoomPlan, tavern } from "./rooms";

// 部屋の組み立て図を、ボクセルの大きさの升に写し、マップの歩けるマスと、カメラから見えるかを確かめる。
const MARGIN = 24, FLOOR = 6, TALL = 130;
// 椅子と腰掛けは、歩けるマスに置く（ADR.md の 2026-12-22 の行）。
const SEATS = new Set([chair(), stool()].map(g => g.size.join()));

// 部屋のボクセルの場所を引く。返す数は、そこにある物のひとまとまり（parts の番号）ごとの bit。何もなければ 0。
function occupancy({ parts }: RoomPlan, { width, height }: TownMap, { seats }: { seats: boolean }): (x: number, y: number, z: number) => number {
  const w = width * VOXELS + 2 * MARGIN, d = height * VOXELS + 2 * MARGIN, filled = new Uint32Array(w * d * (TALL + FLOOR));
  parts.forEach((part, bit) => {
    const pc = Math.cos(part.at.turn), ps = Math.sin(part.at.turn);
    for (const { grid: { min, size, data }, at } of part.pieces) {
      if (!seats && SEATS.has(size.join())) continue;
      for (const [px, py, pz, turn = 0] of at) {
        const c = Math.cos(turn), s = Math.sin(turn);
        for (let y = 0, i = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) for (let x = 0; x < size[0]; x++, i++) {
          const up = y + min[1] + py + FLOOR;
          if (!data[i] || up < 0 || up >= TALL + FLOOR) continue;
          // 斜めに置いた物に隙間ができないよう、1 ボクセルを 4 点で写す。
          for (const ox of [0.25, 0.75]) for (const oz of [0.25, 0.75]) {
            const lx = x + min[0] + ox, lz = z + min[2] + oz, ax = px + lx * c + lz * s, az = pz - lx * s + lz * c;
            const wx = Math.floor(part.at.x + ax * pc + az * ps) + MARGIN, wz = Math.floor(part.at.z - ax * ps + az * pc) + MARGIN;
            if (wx >= 0 && wz >= 0 && wx < w && wz < d) filled[(up * d + wz) * w + wx]! |= 1 << bit;
          }
        }
      }
    }
  });
  return (x, y, z) => {
    const wx = Math.floor(x) + MARGIN, wy = Math.floor(y) + FLOOR, wz = Math.floor(z) + MARGIN;
    return wx < 0 || wy < 0 || wz < 0 || wx >= w || wy >= TALL + FLOOR || wz >= d ? 0 : filled[(wy * d + wz) * w + wx]!;
  };
}

const shop = (kind: "PJ" | "TM", stage: number, members: number): Workshop => ({ plot: 4, name: "見本", kind, stage, members, color: "#2f8f83", built: 0, progress: 0 });
const indoor = (id: string): TownMap => TOWN.maps.get(id as TownMap["id"])!;
const cases: [string, RoomOrder, TownMap][] = [
  ["鐘楼", "belfry", indoor("belfry")],
  ["案内所", "office", indoor("harbor-office")],
  ["闘技場", "arena", indoor("arena")],
  ["酒場", "tavern", indoor("tavern")],
  ["図書館", "library", indoor("library")],
  ["市場", "market", indoor("market")],
  // 机 4・8・12 台は縦の島 1 つ、16 台からは横の島 2 つ（shared の workshopLayout）。
  ...[shop("PJ", 1, 2), shop("PJ", 2, 7), shop("TM", 1, 7), shop("PJ", 3, 11), shop("PJ", 1, 12), shop("PJ", 3, 15), shop("TM", 1, 27)].map(
    (s): [string, RoomOrder, TownMap] => [`工房 ${s.kind} ${s.stage} 段 ${s.members} 人`, s, mapOf(withBuildings(TOWN, 0, [s]), workshopId(4))],
  ),
];

// 格子の外に置こうとした、色のあるボクセルを数える。
function clipped(build: () => unknown): number {
  let out = 0;
  const { set } = Grid.prototype, spy = vi.spyOn(Grid.prototype, "set").mockImplementation(function (this: Grid, x, y, z, paint) {
    if (paint && this.at(x, y, z) < 0) out++;
    return set.call(this, x, y, z, paint);
  });
  build();
  spy.mockRestore();
  return out;
}

test("鐘楼の中の形が、格子の端で切れない", () => {
  expect(clipped(belfry)).toBe(0);
});

test("図書館の中と外の形が、格子の端で切れない", () => {
  expect([clipped(library), clipped(libraryOutside)]).toEqual([0, 0]);
});

test("市場の中と外の形が、格子の端で切れない", () => {
  expect([clipped(market), clipped(marketOutside)]).toEqual([0, 0]);
});

describe.each(cases)("%s", (_, order, map) => {
  const built = planOf(order), ring = map.id === "arena";
  const levelAt = roomLevels[map.id];
  const tiles = Array.from({ length: map.width * map.height }, (_, i) => ({ x: i % map.width, y: Math.floor(i / map.width) }));
  const center = (n: number) => (n + 0.5) * VOXELS;

  if (ring) test("闘技場には天井を付けない", () => expect(ceiling(order, built)).toBeUndefined());
  else test("壁の高さで床を隙間なく覆い、段の上でもランタンが目や頭に当たらない", () => {
    const roof = ceiling(order, built)!;
    const height = built.parts.flatMap(p => p.screens).find(s => s.inward)!.height;
    const panels = roof.pieces.filter(p => p.grid.get(p.grid.min[0], height, p.grid.min[2]));
    const lamps = roof.pieces.filter(p => p.grid.names.includes("glow:1.5"));
    expect(lamps.length).toBeGreaterThan(0);
    for (const { grid, at } of lamps) for (const [x, y, z] of at) {
      for (const dx of [-4, 0, 5]) for (const dz of [-4, 0, 5]) {
        const feet = feetAt(map.id, { x: (x + dx) / VOXELS - 0.5, y: (z + dz) / VOXELS - 0.5 });
        expect(y + grid.min[1] - feet.y).toBeGreaterThan(Math.max(EYE_HEIGHT, WORLD_SCALE.personTiles * VOXELS));
      }
    }
    // マスの中央だけでは工房の半マスの境で抜けても分からないので、床の全ボクセルを見る。
    const floors = built.parts.flatMap(p => p.pieces.filter(piece => piece.floor));
    expect(floors.length).toBeGreaterThan(0);
    for (const { grid, at } of floors) for (const [x, , z] of at) {
      for (let i = x; i < x + grid.size[0]; i++) for (let j = z; j < z + grid.size[2]; j++) {
        if (!panels.some(p => p.grid.get(i, height, j))) throw new Error(`天井の穴 ${i},${j}`);
      }
    }
    if (typeof order !== "string") {
      // 工房の北と東は低い仕切りが外周に来る。梁のすぐ下で外に抜けないか。
      const at = occupancy({ ...built, parts: [...built.parts, roof] }, map, { seats: true });
      const covered = (x: number, z: number) => panels.some(p => p.grid.get(x, height, z));
      for (let x = 0; x < map.width * VOXELS; x++) {
        let z = VOXELS;
        while (z < map.height * VOXELS && !covered(x, z)) z++;
        if (!at(x, height - 8, z) && !at(x, height - 8, z - 1)) throw new Error(`北壁の穴 ${x},${z}`);
      }
      for (let z = VOXELS; z < map.height * VOXELS; z++) {
        let x = map.width * VOXELS - 1;
        while (x > 0 && !covered(x, z)) x--;
        if (!at(x, height - 8, z) && !at(x + 1, height - 8, z)) throw new Error(`東壁の穴 ${x},${z}`);
      }
    }
  });

  if (map.id === "library" || map.id === "market") test("全ての扉の正面で壁を人が通り抜けられる", () => {
    const at = occupancy(built, map, { seats: true });
    for (const { tile: { x, y } } of map.doors) {
      const east = x === map.width - 1;
      let blocked = 0;
      for (let h = 3; h < 32; h++) for (let u = -6; u <= 6; u++) for (let d = -2; d <= 9; d++) {
        if (east ? at(map.width * VOXELS + d, h, center(y) + u) : at(center(x) + u, h, map.height * VOXELS + d)) blocked++;
      }
      expect(blocked, `${x},${y}`).toBe(0);
    }
  });

  if (!ring) test("四方に壁があり、高さがそろう", () => {
    const walls = built.parts.flatMap(({ screens = [] }) => screens).flatMap(({ inward, height }) => (inward === undefined ? [] : [{ inward, height }]));
    expect(new Set(walls.map(({ inward }) => inward.join())).size).toBe(4);
    expect(new Set(walls.map(({ height }) => height)).size).toBe(1);
  });

  if (ring) test("手すりの灯りは 1 つの格子を回して並べる", () => {
    const lights = built.parts.flatMap(part => part.pieces).filter(({ grid }) => grid.size.join() === "5,8,5");
    expect(lights).toHaveLength(1);
    expect(lights[0]!.at.length).toBeGreaterThan(1);
  });

  if (ring) test("舞台の前の一列で、斜めの客席との間に床の穴がない", () => {
    const ground = built.parts.flatMap(part => part.pieces).filter(({ grid }) => grid.min[1] < 0);
    const holes: number[] = [];
    for (let x = 7 * VOXELS; x < 14 * VOXELS; x++) {
      const covered = ground.some(({ grid, at }) => at.some(([px, , pz, turn = 0]) => {
        const dx = x + 0.5 - px, dz = 6 * VOXELS + 0.5 - pz, c = Math.cos(turn), s = Math.sin(turn);
        const u = Math.floor(dx * c - dz * s), v = Math.floor(dx * s + dz * c);
        return grid.get(u, -1, v) || grid.get(u, -2, v);
      }));
      if (!covered) holes.push(x);
    }
    expect(holes).toEqual([]);
  });

  if (levelAt) test("歩けるマスの中央で、床と段の上面が地図の高さに合う", () => {
    // 床・舞台・段は地面の下から積む。上に載せた小物と戸口は除く。
    const ground = built.parts.flatMap(part => part.pieces).filter(({ grid }) => grid.min[1] === -1 || grid.min[1] === -2 || grid.min[1] === -5);
    for (const { x, y } of tiles.filter(tile => map.walkable(tile))) {
      let top = -Infinity;
      for (const { grid, at } of ground) for (const [px, py, pz, turn = 0] of at) {
        // 柱間を回す前の座標に戻す。段に直接描いた座布団・板・忘れ物は石の床に含めない。
        const dx = center(x) - px, dz = center(y) - pz, c = Math.cos(turn), s = Math.sin(turn);
        const u = Math.floor(dx * c - dz * s), v = Math.floor(dx * s + dz * c);
        for (let h = grid.min[1] + grid.size[1] - 1; h >= grid.min[1]; h--) {
          const name = grid.names[grid.get(u, h, v)];
          if (!name || (turn && !/^(cream|stone|lime):/.test(name))) continue;
          top = Math.max(top, py + h + 1);
          break;
        }
      }
      expect(top, `${x},${y}`).toBe(levelAt(x, y));
    }
  });

  test("歩けるマスには床があり、家具がふさがない。床のある歩けないマスには、家具か壁がある", () => {
    const at = occupancy(built, map, { seats: false }), withSeats = occupancy(built, map, { seats: true });
    // マスの真ん中に立った人の体（半径 6、背は 32）に当たる物があるか。低い敷物と暖炉の縁石（高さ 3 まで）は踏める。
    // 闘技場の修理資材や座布団は、見本と同じく足元から 12 まで。
    const blocked = (x: number, y: number) => {
      const level = levelAt?.(x, y) ?? 0;
      for (let h = level + (ring ? 12 : 3); h < level + 32; h++) for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) if (a * a + b * b <= 36 && at(center(x) + a, h, center(y) + b)) return true;
      return false;
    };
    const furnished = (x: number, y: number) => {
      for (let h = 8; h < 40; h++) for (let a = 0; a < VOXELS; a++) for (let b = 0; b < VOXELS; b++) if (withSeats(x * VOXELS + a, h, y * VOXELS + b)) return true;
      return false;
    };
    // 闘技場の砂の足跡と溝は 1 だけくぼむ。
    const wrong = tiles.flatMap(({ x, y }) => {
      const floor = at(center(x), -1, center(y)) !== 0 || (ring && at(center(x), -2, center(y)) !== 0);
      if (map.walkable({ x, y })) return !floor ? [`${x},${y} に床がない`] : blocked(x, y) ? [`${x},${y} がふさがっている`] : [];
      return floor && !furnished(x, y) ? [`${x},${y} は歩けないのに何もない`] : [];
    });
    expect(wrong).toEqual([]);
  });

  test("歩ける所のどこ（1/4 マス刻み）に立っても、8 方向のどこからでも、体の 1/4 以上が見える", () => {
    const at = occupancy(built, map, { seats: true }), up = new Vector3(0, 1, 0), hidden: string[] = [];
    const spots = Array.from({ length: map.width * map.height * 16 }, (_, i) => ({ x: (i % (map.width * 4)) / 4, y: Math.floor(i / (map.width * 4)) / 4 }));
    for (const { x, y } of spots.filter(spot => clear(map, spot))) for (let k = 0; k < 8; k++) {
      const level = levelAt ? feetAt(map.id, { x, y }).y : 0;
      const me = new Vector3(center(x), level + 6, center(y)), eye = cameraOffset((k * Math.PI) / 4, cameraDistance(844)).add(me);
      // 消した壁と、透かした物は、体を隠さない。
      const mask = built.parts.reduce((bits, { screens }, i) => (screens.every(s => lookOf(s, eye, me) === "shown") ? bits | (1 << i) : bits), 0);
      const right = new Vector3().crossVectors(up, eye.clone().sub(me)).normalize();
      let seen = 0;
      for (const h of [3, 8, 13, 18, 23, 28]) for (const side of [-5, 0, 5]) {
        const from = new Vector3(center(x), level + h, center(y)).addScaledVector(right, side), to = eye.clone().sub(from).normalize();
        let clear = true;
        for (let t = 9; clear && from.y + to.y * t < TALL; t++) clear = (at(from.x + to.x * t, from.y + to.y * t, from.z + to.z * t) & mask) === 0;
        if (clear) seen++;
      }
      if (seen < 18 / 4) hidden.push(`${x},${y} を ${k * 45} 度から見ると ${seen}/18`);
    }
    expect(hidden).toEqual([]);
  });
});

test.each(cases)("%s の吊りランタンは、家具・柱・壁にめり込まない", (_, order, map) => {
  const plan = planOf(order), at = occupancy(plan, map, { seats: true }), lanterns = (ceiling(order, plan)?.pieces ?? []).filter(({ grid }) => grid.size[0] === 9 && grid.size[2] === 9);
  // 暖炉のように、いつも明るい光には吊らない。
  expect(lanterns).toHaveLength(order === "arena" ? 0 : plan.glows.filter(({ always }) => !always).length);
  const buried = lanterns.map(({ grid: { min, size, data }, at: spots }) => {
    const [px, py, pz] = spots[0]!;
    let count = 0;
    for (let y = 0, i = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) for (let x = 0; x < size[0]; x++, i++) if (data[i] && at(px + min[0] + x, py + min[1] + y, pz + min[2] + z)) count++;
    return count;
  });
  expect(buried).toEqual(lanterns.map(() => 0));
});

test.each(cases.filter(([, order]) => typeof order !== "string"))("%s で、入口から歩いて近づく間、看板が天井の梁とランタンに隠れない", (_, order, map) => {
  const plan = planOf(order), at = occupancy({ parts: [ceiling(order, plan)!], glows: [] }, map, { seats: true });
  const wall = plan.parts.find(({ sign }) => sign !== undefined)!, sign = wall.sign!, door = map.doors[0]!.tile, hidden: string[] = [];
  let looked = 0;
  for (let y = door.y; y * VOXELS > wall.at.z + VOXELS; y--) for (let x = door.x - 1; x <= door.x + 1; x++) {
    if (!map.walkable({ x, y })) continue;
    const eye = new Vector3((x + 0.5) * VOXELS, EYE_HEIGHT, (y + 0.5) * VOXELS);
    for (const u of [-0.45, -0.25, 0, 0.25, 0.45]) for (const v of [-0.4, 0, 0.4]) {
      const to = new Vector3(wall.at.x + sign.x + sign.w * u, sign.y + sign.h * v, wall.at.z + sign.z), way = to.clone().sub(eye), far = way.length();
      way.normalize();
      looked++;
      for (let t = 2; t < far - 0.5; t += 0.5) if (at(eye.x + way.x * t, eye.y + way.y * t, eye.z + way.z * t)) { hidden.push(`${x},${y} から (${u}, ${v})`); break; }
    }
  }
  expect(looked).toBeGreaterThan(50);
  expect(hidden).toEqual([]);
});

test("壁を透かしたり消したりしなければ、体が見えないマスがある（上の確かめが、隠れるのを見つけられる）", () => {
  const map = indoor("tavern"), at = occupancy(tavern(), map, { seats: true });
  // 酒場の奥の壁の前に立って、北から見る。
  const me = new Vector3(5.5 * VOXELS, 20, 2.5 * VOXELS), to = cameraOffset(Math.PI, cameraDistance(844)).normalize();
  expect(Array.from({ length: 60 }, (_, t) => at(me.x + to.x * t, me.y + to.y * t, me.z + to.z * t)).some(bits => bits !== 0)).toBe(true);
});

test.each(cases)("%s の床より高い格子は、最下段の全ボクセルに底がある", (_, order) => {
  const plan = planOf(order), top = ceiling(order, plan);
  const triangle = new Triangle();
  for (const part of [...plan.parts, top]) for (const piece of part?.pieces ?? []) {
    const { grid: { min, size, data } } = piece;
    const cells = data.subarray(0, size[0] * size[2]).filter(Boolean).length;
    if (!cells) continue;
    for (const placement of piece.at) {
      const [, y, , , scale = 1] = placement, bottom = y + min[1] * scale;
      if (bottom <= 0) continue;
      // 隣の物や同じ格子の別の段の面では通らないように、配置ごとに底の面積を調べる。
      const one = { ...part!, pieces: [{ ...piece, at: [placement] }] };
      const extra = part === top ? packExtras({ parts: [], glows: [] }, one) : packExtras({ parts: [one], glows: [] });
      let area = 0;
      for (const { skins } of extra) for (const { position, normal, index } of skins) {
        for (let i = 0; i < index.length; i += 3) {
          const a = index[i]!;
          if (normal[a * 4 + 1] !== -127 || Math.abs(position[a * 3 + 1]! - bottom) > 0.001) continue;
          triangle.a.fromArray(position, a * 3);
          triangle.b.fromArray(position, index[i + 1]! * 3);
          triangle.c.fromArray(position, index[i + 2]! * 3);
          area += triangle.getArea();
        }
      }
      expect(area, `${size.join("x")} 高さ ${bottom}`).toBeCloseTo(cells * scale ** 2, 1);
    }
  }
}, 60000);
