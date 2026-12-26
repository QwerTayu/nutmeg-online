import { expect, test } from "vitest";
import type { Grid } from "../voxel/grid";
import { belfry } from "../voxel/pieces";
import { TOPS } from "./belfry-sign";

test("段の光は、鐘楼のその段の高さに出す", () => {
  const top = ({ size: [w, h, d], data, min }: Grid) => {
    for (let y = h - 1; y >= 0; y--) if (data.subarray(y * w * d, (y + 1) * w * d).some(id => id !== 0)) return y + min[1];
    return 0;
  };
  for (const stage of [1, 2, 3, 5]) expect(Math.abs(top(belfry(stage)) - TOPS[stage]!), `${stage} 段`).toBeLessThan(8);
});
