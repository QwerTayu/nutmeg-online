import { Raycaster, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { Grid, color, createMaterials, hash, solidify } from "../voxel/grid";
import { ELEVATION, FOV } from "../view3d";
import { workshop } from "./buildings";
import { BULK, type PackedShape, blockedAt, bulkOf, coarsened, joinShapes, packPieces, unpackShape, packShape } from "./shape";
import { JOBS, guildRamp } from "./shapes";
import { distantTree, farTree } from "./harbor";
import { hillWall } from "./land";

type Three = readonly [number, number, number];
const face = (voxel: Three, normal: Three) => `${voxel.join()} ${normal.join()}`;
// 残した四角を、ボクセル 1 つ分の面に分けた一覧。
function facesOf({ parts }: PackedShape): Set<string> {
  const out = new Set<string>();
  for (const { position, normal, index } of parts) for (let k = 0; k < index.length; k += 6) {
    const corners = [0, 1, 2, 5].map(i => index[k + i]! * 4), n = [0, 1, 2].map(axis => Math.sign(normal[corners[0]! + axis]!)) as unknown as Three;
    const range = [0, 1, 2].map(axis => corners.map(at => position[at + axis]!)).map(all => [Math.min(...all), Math.max(...all)] as const);
    // 面のすぐ裏のボクセル
    const [xs, ys, zs] = range.map(([low, high], axis) => (n[axis] ? [n[axis]! > 0 ? low - 1 : low] : Array.from({ length: high - low }, (_, i) => low + i))) as [number[], number[], number[]];
    for (const x of xs) for (const y of ys) for (const z of zs) out.add(face([x, y, z], n));
  }
  return out;
}
// from から向き way へ進んで、初めて当たるボクセルの面。
function firstFace(g: Grid, from: Three, way: Three): string | null {
  const cell = from.map(Math.floor) as [number, number, number], step = way.map(Math.sign);
  const next = way.map((w, k) => (w === 0 ? Infinity : ((w > 0 ? cell[k]! + 1 : cell[k]!) - from[k]!) / w)), delta = way.map(w => Math.abs(1 / w));
  for (let i = 0; i < 1500; i++) {
    const axis = next.indexOf(Math.min(...next));
    cell[axis]! += step[axis]!;
    next[axis]! += delta[axis]!;
    if (g.get(...cell)) return face(cell, [0, 1, 2].map(k => (k === axis ? -step[k]! : 0)) as unknown as Three);
    if (cell[1] < g.min[1]) return null;
  }
  return null;
}

describe("見えない面を捨てる", () => {
  test("浮いた箱は、底の面だけを捨てる", () => {
    const g = new Grid(0, 0, 0, 5, 9, 5).box(0, 4, 0, 5, 9, 5, "lime:2");
    expect(solidify(g, createMaterials()).faces).toBe(6);
    expect(packShape(g).faces).toBe(5);
  });
  test("whole を渡すと、どの面も捨てない（正面から寄る掲示板）", () => {
    const g = new Grid(0, 0, 0, 5, 9, 5).box(0, 4, 0, 5, 9, 5, "lime:2");
    expect(packShape(g, {}, true).faces).toBe(6);
  });
  test("閉じた部屋の内側は捨て、窓を開けると窓から見える分が残る", () => {
    const room = () => new Grid(0, 0, 0, 9, 9, 9).box(0, 0, 0, 9, 9, 9, "lime:2").cut(1, 1, 1, 8, 8, 8);
    expect(packShape(room()).faces).toBe(5);
    const open = facesOf(packShape(room().cut(4, 4, 9, 5, 5, 9)));
    // 窓の向かいの壁の、内側の面
    expect(open.has(face([4, 2, 0], [0, 0, 1]))).toBe(true);
    // 窓より上の内側は、見下ろすカメラからは見えない
    expect(open.has(face([4, 8, 0], [0, 0, 1]))).toBe(false);
  });
  test("町のカメラのどの視線が当たる面も、残っている", () => {
    // 画面の上の端と下の端の視線が、水平から何ラジアン下を向くか。上の端でも下を向くので、空は映らない。
    const half = (FOV * Math.PI) / 360;
    expect(ELEVATION - half).toBeGreaterThan(0);
    const g = workshop({ kind: "shop", level: 3, mat: "ochre", seed: 2 }), kept = facesOf(packShape(g));
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      const pitch = ELEVATION + (hash(i, 1) * 2 - 1) * half, yaw = hash(i, 2) * Math.PI * 2;
      const way = [Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)] as const;
      const aim = [hash(i, 3) * 100 - 50, hash(i, 4) * 100, hash(i, 5) * 90 - 45] as const;
      const hit = firstFace(g, aim.map((v, k) => v - way[k]! * 500) as unknown as Three, way);
      if (hit === null) continue;
      hits++;
      expect(kept.has(hit), hit).toBe(true);
    }
    expect(hits).toBeGreaterThan(2000);
  });
});

describe("省いた面だけを作る（自分の目線で足す分）", () => {
  const rest = (g: Grid, whole: boolean | number = false) => packShape(g, {}, whole, undefined, true);
  test("浮いた箱では、底の面だけになる", () => {
    const g = new Grid(0, 0, 0, 5, 9, 5).box(0, 4, 0, 5, 9, 5, "lime:2");
    expect(rest(g).faces).toBe(1);
    expect([...facesOf(rest(g))].every(key => key.endsWith("0,-1,0"))).toBe(true);
  });
  test("全部の面を残す形（掲示板）では、何も返さない", () => {
    expect(rest(new Grid(0, 0, 0, 5, 9, 5).box(0, 4, 0, 5, 9, 5, "lime:2"), true).parts).toEqual([]);
  });
  test("全部を合わせた形は、斜め上の分と省いた分の和になる", () => {
    const g = workshop({ kind: "shop", level: 2, mat: "ochre", seed: 2 }), all = facesOf(packShape(g, {}, false, undefined, "all"));
    expect([...all].sort()).toEqual([...facesOf(packShape(g)), ...facesOf(rest(g))].sort());
  });
  test("粗い格子は、2 ボクセル角を、いちばん多い色の 1 つにまとめる。半分より空いたところは空きにする", () => {
    const g = new Grid(-3, 0, 0, 4, 5, 3).box(-2, 0, 0, 1, 3, 3, "lime:2").box(-2, 0, 0, -2, 0, 1, "lime:1").set(4, 5, 3, "lime:2"), coarse = coarsened(g, 2);
    expect([coarse.min, coarse.size]).toEqual([[-2, 0, 0], [5, 3, 2]]);
    expect(Array.from({ length: 5 }, (_, i) => coarse.names[coarse.get(i - 2, 0, 0)])).toEqual([null, "lime:2", "lime:2", null, null]);
    expect(coarse.get(2, 2, 1)).toBe(0);
  });
  test("遠くの木の面は、近くの木の 6 分の 1 より少ない", () => {
    for (const recipe of [["tree", 0], ["cypress"]] as const) {
      const { near, far } = JOBS.around(recipe);
      expect(far!.faces).toBeLessThan(near.faces / 6);
    }
    expect(JOBS.around(["lamp"]).far).toBeNull();
  });
  test("丘の木は遠くでも幹から先端まで残し、斜め上と見晴らし台の形を変えない", () => {
    for (const kind of [0, 1] as const) {
      const grid = farTree(kind), simple = distantTree(kind), recipe = ["farTree", kind] as const;
      const { near, far } = JOBS.around(recipe);
      expect(JOBS.shape(recipe)).toEqual(packShape(grid));
      expect(near).toEqual(packShape(grid, {}, false, undefined, "all"));
      expect(far!.faces).toBeLessThan(near.faces / 3);
      expect(facesOf(far!)).toEqual(facesOf(packShape(simple, {}, false, undefined, "all")));
      for (let y = 0; y < grid.size[1]; y++) {
        const layer = (g: Grid) => g.names[g.get(0, y, 0)]?.split(":")[0];
        expect(layer(simple)).toBe(layer(grid));
      }
    }
  });
  test("丘の壁は自分の目線だけで、地中を向いた裏面だけを落とす", () => {
    for (const ivy of [0, 1, 2] as const) {
      const grid = hillWall(ivy), full = facesOf(packShape(grid, {}, false, undefined, "all"));
      const kept = facesOf(JOBS.around(["hillWall", ivy]).near);
      expect(kept.size).toBeLessThan(full.size);
      expect(kept).toEqual(new Set([...full].filter(key => !key.endsWith(",0 0,0,-1"))));
      expect(JOBS.shape(["hillWall", ivy])).toEqual(packShape(grid));
    }
  });
  test("閉じた部屋の内側は、どこからも見えないので作らない。窓を開けると作る", () => {
    const room = () => new Grid(0, 0, 0, 9, 9, 9).box(0, 0, 0, 9, 9, 9, "lime:2").cut(1, 1, 1, 8, 8, 8);
    expect(facesOf(rest(room())).has(face([4, 9, 4], [0, -1, 0]))).toBe(false);
    expect(facesOf(rest(room().cut(4, 4, 9, 5, 5, 9))).has(face([4, 9, 4], [0, -1, 0]))).toBe(true);
  });
  test("床のない箱の内側は、地面に置けば作らない。浮かせて置けば、下から見えるので作る", () => {
    const box = new Grid(0, 0, 0, 9, 9, 9).box(0, 0, 0, 9, 9, 9, "lime:2").cut(1, 0, 1, 8, 8, 8), lid = face([4, 9, 4], [0, -1, 0]);
    expect(packShape(box, {}, false, undefined, true).faces).toBe(0);
    expect(facesOf(packShape(box, {}, false, undefined, true, 40)).has(lid)).toBe(true);
  });
  test("斜め上の分と合わせると、どの高さからどの向きに見ても、当たる面が必ずある。同じ面は重ならない", () => {
    const g = workshop({ kind: "shop", level: 3, mat: "ochre", seed: 2 }), kept = facesOf(packShape(g)), more = facesOf(rest(g));
    expect([...more].filter(key => kept.has(key))).toEqual([]);
    let hits = 0, only = 0;
    for (let i = 0; i < 4000; i++) {
      const pitch = (hash(i, 1) * 2 - 1) * 1.4, yaw = hash(i, 2) * Math.PI * 2;
      const way = [Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)] as const;
      const aim = [hash(i, 3) * 100 - 50, hash(i, 4) * 100, hash(i, 5) * 90 - 45] as const;
      const from = aim.map((v, k) => v - way[k]! * 110) as unknown as Three, hit = firstFace(g, from, way);
      // 建物のまわりに立って見る。地面の下からは見ない。
      if (hit === null || from[1] < 0 || (from[0] >= g.min[0] && from[0] <= g.min[0] + g.size[0] && from[2] >= g.min[2] && from[2] <= g.min[2] + g.size[2])) continue;
      hits++;
      if (!kept.has(hit)) only++;
      expect(kept.has(hit) || more.has(hit), hit).toBe(true);
    }
    expect(hits).toBeGreaterThan(1000);
    expect(only).toBeGreaterThan(0);
  });
  test("工房・建設予定地・組み合わせた形（闘技場）も、省いた面だけを頼める", () => {
    const style = { kind: "shop", level: 1, mat: "ochre", seed: 2 } as const;
    for (const [all, more] of [
      [JOBS.workshop(style, "#2f8f83", true), JOBS.workshop(style, "#2f8f83", true, true)],
      [JOBS.site(5, 4), JOBS.site(5, 4, true)],
      [JOBS.shape(["arena"]), JOBS.shape(["arena"], true)],
    ] as const) {
      expect(more.faces).toBeGreaterThan(0);
      expect(more.faces).toBeLessThan(all.faces);
    }
  });
});

describe("色", () => {
  const paint = (name: string, tint = {}) => {
    const part = packShape(new Grid(0, 0, 0, 0, 0, 0).set(0, 0, 0, name), tint).parts[0]!;
    // 上の面の 1 つ目の角
    const at = Array.from({ length: part.normal.length / 4 }, (_, i) => i * 4).find(i => part.normal[i + 1]! > 0)!;
    return [0, 1, 2].map(k => part.color[at + k]! / 65535);
  };
  test("塗り替える素材は、渡した 4 段の色になる", () => {
    const ramp = guildRamp("#2f8f83");
    expect(ramp[2]).toBe("#2f8f83");
    // 1 つだけのボクセルの上の面は、角の陰が付かないので、素材の色そのもの
    color("lime:2").toArray().forEach((v, k) => expect(paint("lime:2")[k]).toBeCloseTo(v, 3));
    const want = packShape(new Grid(0, 0, 0, 0, 0, 0).set(0, 0, 0, "plum:2"), { plum: ["#000000", "#000000", "#2f8f83", "#ffffff"] });
    expect(want.parts[0]!.color).toEqual(packShape(new Grid(0, 0, 0, 0, 0, 0).set(0, 0, 0, "plum:2"), { plum: ramp }).parts[0]!.color);
    expect(paint("plum:2", { plum: ramp })).not.toEqual(paint("plum:2"));
    // ほかの素材は変わらない
    expect(paint("lime:2", { plum: ramp })).toEqual(paint("lime:2"));
  });
});

test("2 つの形をつなぐと、両方の面が残る", () => {
  const a = packShape(new Grid(0, 0, 0, 1, 1, 1).box(0, 0, 0, 1, 1, 1, "lime:2")), b = packShape(new Grid(5, 0, 0, 6, 1, 1).box(5, 0, 0, 5, 1, 1, "timber:1").box(6, 0, 0, 6, 1, 1, "glow:2"));
  const both = joinShapes(a, b);
  expect(both.faces).toBe(a.faces + b.faces);
  expect(both.parts.map(part => part.kind)).toEqual(["solid", "glow"]);
  expect(facesOf(both)).toEqual(new Set([...facesOf(a), ...facesOf(b)]));
});

describe("視線が物に当たるか", () => {
  // 幅 40・高さ 30・奥行き 4 の壁。足元に、高さ 12 の口がある
  const wall = bulkOf(new Grid(-20, 0, 0, 19, 29, 3).box(-20, 0, 0, 19, 29, 3, "lime:2").cut(-4, 0, 0, 3, 11, 3));
  const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
  test("壁に当たれば、そこまでの長さ", () => {
    // 壁の手前の面は z = 4。粗い格子で調べるので、少し奥で当たる
    const length = blockedAt(wall, at(10, 15, 100), at(10, 15, -100))!;
    expect(length).toBeGreaterThanOrEqual(96);
    expect(length).toBeLessThan(96 + BULK);
  });
  test("壁の上・横・口を通れば、当たらない", () => {
    expect(blockedAt(wall, at(0, 80, 60), at(0, 20, -60))).toBeNull();
    expect(blockedAt(wall, at(40, 15, 60), at(40, 15, -60))).toBeNull();
    expect(blockedAt(wall, at(0, 6, 60), at(0, 6, -60))).toBeNull();
  });
  test("壁の手前で終われば、当たらない", () => expect(blockedAt(wall, at(10, 15, 100), at(10, 15, 20))).toBeNull());
});

test("側面の継ぎ目だけを除き、奥に続く面は残す", () => {
  const grid = new Grid(0, 0, 0, 0, 0, 2).box(0, 0, 0, 0, 0, 2, "stone:2");
  const faces = facesOf(packShape(grid, {}, false, (_, z, nx) => nx > 0 && z === 0));
  expect(faces.has(face([0, 0, 0], [1, 0, 0]))).toBe(false);
  expect(faces.has(face([0, 0, 1], [1, 0, 0]))).toBe(true);
});

test("闘技場の門の通路から左右の内壁が見える", () => {
  const gate = unpackShape(JOBS.shape(["arena"]), createMaterials());
  gate.updateMatrixWorld();
  for (const side of [-1, 1]) {
    const ray = new Raycaster(new Vector3(0, 10, 58.5), new Vector3(side, 0, 0));
    expect(ray.intersectObject(gate)[0]?.distance).toBeCloseTo(13);
  }
});

test("町の建物の高い位置に取り付けた格子の底は、自分の目線だけで足す", () => {
  const grid = new Grid(0, -2, 0, 0, -2, 0).set(0, -2, 0, "lime:2");
  const piece = [grid, 0, 40, 0] as const;
  expect(packPieces([piece]).faces).toBe(5);
  expect(packPieces([piece], true).faces).toBe(1);
});
