import { expect, test } from "vitest";
import { caravel } from "./caravel";

// 写した船が、見本（docs/design/voxel/src/harbor.js）と同じ格子（ボクセルの場所と色）になるかを、両方を動かして比べる。
const files = import.meta.glob("../../../docs/design/voxel/src/harbor.js", { eager: true });
const sample = Object.values(files)[0] as { caravel: typeof caravel };

test("船は、見本と同じ形", () => {
  const a = caravel(), b = sample.caravel();
  expect([a.min, a.size, a.names]).toEqual([b.min, b.size, b.names]);
  expect(a.data.some(id => id !== 0)).toBe(true);
  // toEqual で比べると遅い。
  expect(a.data.findIndex((id, i) => id !== b.data[i])).toBe(-1);
});
