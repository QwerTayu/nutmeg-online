import { describe, expect, test } from "vitest";
import type { Grid } from "../voxel/grid";
import * as buildings from "./buildings";
import * as harbor from "./harbor";

// 見本（docs/design/voxel/src/）から写した形が、見本の JavaScript と同じ格子を作るかを、両方を動かして比べる。
// 町に合わせて形を変えたもの（工房・荷の台・地面など）は、ここでは比べない。
const files = import.meta.glob("../../../docs/design/voxel/src/{buildings,harbor}.js", { eager: true });
const load = (name: string) => files[`../../../docs/design/voxel/src/${name}.js`];
type Parts = { buildings: typeof buildings; harbor: typeof harbor };
const ours: Parts = { buildings, harbor }, sample = { buildings: load("buildings"), harbor: load("harbor") } as Parts;

function expectSame(build: (parts: Parts) => Grid): void {
  const a = build(ours), b = build(sample);
  expect(a.min).toEqual(b.min);
  expect(a.size).toEqual(b.size);
  expect(a.names).toEqual(b.names);
  expect(a.data.some(id => id !== 0)).toBe(true);
  // 大きな配列を toEqual で比べると遅いので、初めて食い違うところを探す
  expect(a.data.findIndex((id, i) => id !== b.data[i])).toBe(-1);
}

describe("見本と同じ形", () => {
  test("酒場", () => expectSame(p => p.buildings.tavern()));
  test("港の案内所", () => expectSame(p => p.buildings.office()));
  test("船", () => expectSame(p => p.harbor.caravel()));
  test.each([0, 1, 2, 3])("小舟 %i", seed => expectSame(p => p.harbor.boat(seed)));
  test.each(["red", "sea"])("杭 %s", c => expectSame(p => p.harbor.pole(c)));
  test("荷", () => expectSame(p => p.harbor.cargo(0)));
  test.each([true, false])("鴎 %s", up => expectSame(p => p.harbor.gull(up)));
  test("三角旗", () => expectSame(p => p.harbor.bunting(200, 16)));
  test.each([["rose", 0], ["mist", 2]] as const)("遠くの家 %s", (mat, seed) => expectSame(p => p.harbor.farHouse(mat, seed)));
  test.each([0, 1] as const)("遠くの木 %i", kind => expectSame(p => p.harbor.farTree(kind)));
  test("岩", () => expectSame(p => p.harbor.crag(0)));
});
