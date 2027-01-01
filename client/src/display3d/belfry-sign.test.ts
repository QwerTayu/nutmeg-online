import { expect, test } from "vitest";
import type { Grid } from "../voxel/grid";
import { belfry } from "../voxel/pieces";
import { TOPS, shrunk } from "./belfry-sign";

test("段の光は、鐘楼のその段の高さに出す", () => {
  const top = ({ size: [w, h, d], data, min }: Grid) => {
    for (let y = h - 1; y >= 0; y--) if (data.subarray(y * w * d, (y + 1) * w * d).some(id => id !== 0)) return y + min[1];
    return 0;
  };
  for (const stage of [1, 2, 3, 5]) expect(Math.abs(top(belfry(stage)) - TOPS[stage]!), `${stage} 段`).toBeLessThan(8);
});

test("自分の目線で近づいても、札は画面の上で決まった大きさより大きくならない", () => {
  // 1 ボクセルが画面の上で何 CSS px になるか。札の大きさは、これに比例する。
  const px = (away: number, height: number, fov: number, share: number) => (shrunk(share, away, fov, height) * height) / (2 * away * Math.tan((fov * Math.PI) / 360));
  for (const [height, fov] of [[844, 74], [390, 58]] as const) {
    const full = px(100, height, fov, 1);
    for (const away of [3, 12, 40, 200]) expect(px(away, height, fov, 1)).toBeCloseTo(full);
    expect(px(5000, height, fov, 1)).toBeLessThan(full);
    expect(shrunk(1, 5000, fov, height)).toBe(1);
    // 上からの見え方では、縮めない。
    expect(shrunk(0, 12, fov, height)).toBe(1);
  }
});
