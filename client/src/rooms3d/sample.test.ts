import { DAYLIGHT, OUTDOOR, TOWN, type TownMap, type Workshop, mapOf, withWorkshops, workshopId } from "@nutmeg/shared";
import { type BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Scene, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Grid } from "../voxel/grid";
import * as furniture from "./furniture";
import { Rooms } from "./room";
import * as rooms from "./rooms";

// 写した家具と部屋が、見本（docs/design/voxel/src/）の JavaScript と同じ形を作るかを、同じ入力で両方を動かして比べる。
// 見本を変えて、ここが通らなくなったら、client/src/rooms3d/ にも同じ変更を写す。
type SampleRoom = { g: Group; lights: readonly (readonly [number, number, number, number, 1?])[] };
type SampleRooms = {
  office: () => SampleRoom;
  tavern: () => SampleRoom;
  workshop: (o: { kind: "PJ" | "TM"; stage: number; members: number; color: string }) => SampleRoom;
};
const files = import.meta.glob("../../../docs/design/voxel/src/{furniture,rooms}.js", { eager: true });
const sampleFurniture = files["../../../docs/design/voxel/src/furniture.js"] as typeof furniture;
const sampleRooms = files["../../../docs/design/voxel/src/rooms.js"] as SampleRooms;

describe("家具は、見本と同じ格子になる", () => {
  test.each<[string, (f: typeof furniture) => Grid]>([
    ["椅子", f => f.chair("sea")],
    ["腰掛け", f => f.stool()],
    ...[0, 1, 2, 3].map((k): [string, (f: typeof furniture) => Grid] => [`丸テーブル ${k}`, f => f.roundTable(k)]),
    ["L 字のカウンター", f => f.bar(208, 20, 43)],
    ["酒瓶の棚", f => f.shelf(200, 3, "bottle", { seed: 2, step: 14, y0: 14 })],
    ["帳面の棚", f => f.shelf(34, 3, "book", { seed: 5, step: 13, y0: 4 })],
    ["仕分けの棚", f => f.shelf(34, 3, "mail", { seed: 3, step: 13, y0: 4 })],
    ["品物の棚", f => f.shelf(30, 3, "ware", { seed: 4, accent: "plum", step: 14, y0: 12 })],
    ["暖炉", f => f.fireplace()],
    ["ピアノ", f => f.piano()],
    ["植木", f => f.plant(2)],
    ["敷物", f => f.rug(24, 56, "sea")],
    ["机（帳面）", f => f.desk(2, "green")],
    ["机（杯）", f => f.desk(7, "green")],
    ["売り台", f => f.counter(34, "sea")],
    ["船の模型の台", f => f.showcase(0, "red")],
    ["杯の台", f => f.showcase(1, "red")],
    ["旗", f => f.banner("green", 34)],
    ["海図", f => f.chart(74, 34)],
    ["壁の灯り", f => f.wallLamp()],
    ["扉", f => f.roomDoor()],
    ["色の扉", f => f.roomDoor("sea")],
  ])("%s", (_, build) => {
    const mine = build(furniture), theirs = build(sampleFurniture);
    expect(mine.min).toEqual(theirs.min);
    expect(mine.size).toEqual(theirs.size);
    expect(mine.names).toEqual(theirs.names);
    // 大きな配列を toEqual で比べると遅いので、初めて食い違うところを自分で探す。
    expect(mine.data.findIndex((id, i) => id !== theirs.data[i])).toBe(-1);
  });
});

// 部屋の中の面の、頂点の数と、場所と色のモーメント（座標や色を掛け合わせて全部足した数）。
// 見本は物ごとに Mesh を分け、写した方は 1 つにまとめているので、面の並びによらない数で比べる。
function moments(root: Group): number[] {
  const sums = Array.from({ length: 12 }, () => 0), at = new Vector3(), world = new Matrix4(), instance = new Matrix4();
  root.updateMatrixWorld(true);
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const geometry = mesh.geometry as BufferGeometry, position = geometry.getAttribute("position"), color = geometry.getAttribute("color");
    for (let k = 0; k < (mesh instanceof InstancedMesh ? mesh.count : 1); k++) {
      world.copy(mesh.matrixWorld);
      if (mesh instanceof InstancedMesh) {
        mesh.getMatrixAt(k, instance);
        world.multiply(instance);
      }
      for (let i = 0; i < position.count; i++) {
        const { x, y, z } = at.fromBufferAttribute(position, i).applyMatrix4(world);
        const [r, g, b] = color === undefined ? [1, 1, 1] : [color.getX(i), color.getY(i), color.getZ(i)];
        [1, x, y, z, x * x, y * y, z * z, x * z, r * x, g * y, b * z, r * x * z].forEach((v, n) => { sums[n]! += v; });
      }
    }
  });
  return sums;
}
function shownRoom(map: TownMap, shops: readonly Workshop[] = []): Group {
  const scene = new Scene();
  expect(new Rooms(scene).show(map, shops)).toBe(true);
  return scene.children[0] instanceof Group ? scene.children[0] : expect.fail("部屋が出ていない");
}
function expectSameRoom(mine: Group, plan: rooms.RoomPlan, theirs: SampleRoom): void {
  const a = moments(mine), b = moments(theirs.g);
  expect(a[0]).toBe(b[0]);
  a.forEach((v, i) => expect(Math.abs(v - b[i]!) / Math.max(1, Math.abs(b[i]!)), `${i} 番目の和`).toBeLessThan(1e-5));
  // 灯りは、並びの順によらず、場所と強さが同じ。
  const sorted = (glows: readonly (readonly (number | boolean)[])[]) => glows.map(g => g.join(" ")).sort();
  expect(sorted(plan.glows.map(({ at, power, always }) => [...at, power, always ?? false]))).toEqual(sorted(theirs.lights.map(([x, y, z, power, always]) => [x, y, z, power, always === 1])));
}

describe("部屋は、見本と同じ形になる", () => {
  beforeEach(() => {
    // 看板の文字を描く canvas の代わり。
    const context = { fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 200 }) };
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("案内所", () => expectSameRoom(shownRoom(TOWN.maps.get("harbor-office" as TownMap["id"])!), rooms.office(), sampleRooms.office()));
  test("酒場", () => expectSameRoom(shownRoom(TOWN.maps.get("tavern" as TownMap["id"])!), rooms.tavern(), sampleRooms.tavern()));
  test.each([
    ["PJ", 1, 3, "sea", "#4d94b8"],
    ["PJ", 2, 6, "red", "#c25547"],
    ["PJ", 3, 14, "plum", "#8a76a8"],
    ["TM", 1, 5, "green", "#427545"],
  ] as const)("工房 %s %i 段 %i 人", (kind, stage, members, material, color) => {
    const shop: Workshop = { plot: 4, name: "見本", kind, stage, members, color, built: 0, progress: 0 };
    expectSameRoom(shownRoom(mapOf(withWorkshops(TOWN, [shop]), workshopId(4)), [shop]), rooms.workshop(shop), sampleRooms.workshop({ kind, stage, members, color: material }));
  });

  test("窓の硝子の色は、見本と同じ昼の空の色", () => {
    const colors: string[] = [];
    shownRoom(TOWN.maps.get("tavern" as TownMap["id"])!).traverse(o => {
      if (o instanceof Mesh && o.material instanceof MeshBasicMaterial && !o.material.vertexColors) colors.push(o.material.color.getHexString());
    });
    expect(new Set(colors)).toEqual(new Set([new Color(DAYLIGHT.day.mid).getHexString()]));
  });

  test("屋外には部屋を出さない", () => {
    const scene = new Scene();
    expect(new Rooms(scene).show(OUTDOOR, [])).toBe(false);
    expect(scene.children).toEqual([]);
  });
});
