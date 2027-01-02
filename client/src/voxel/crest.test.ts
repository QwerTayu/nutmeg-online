import { expect, test } from "vitest";
import { caravel } from "../town3d-world/harbor";
import { FLAG_CREST, SAIL_CREST } from "./crest";

test.each([["帆", SAIL_CREST], ["旗", FLAG_CREST]])("%sのロゴは、縦と横の升の数が同じ", (_, rows) => {
  for (const row of rows) expect(row).toHaveLength(rows.length);
});

test("帆のロゴは、どちらの面から見ても N が裏返らない", () => {
  const ship = caravel(), [x0, y0, z0] = ship.min, [width, height, depth] = ship.size;
  // 帆は 2 升の厚みで、-x の面と +x の面に別々に描く。面ごとに、ロゴの色の升を、正面から見た左からの列と、上からの行で集める。
  const faces: (readonly [column: number, row: number])[][] = [[], []];
  for (let y = y0; y < y0 + height; y++) for (let z = z0; z < z0 + depth; z++) for (let x = x0; x < x0 + width; x++) {
    if (!ship.names[ship.get(x, y, z)]?.startsWith("nutmeg:")) continue;
    const plus = ship.get(x - 1, y, z) !== 0;
    faces[plus ? 1 : 0]!.push([plus ? -z : z, -y]);
  }
  const drawn = faces.map(cells => {
    const left = Math.min(...cells.map(([column]) => column)), top = Math.min(...cells.map(([, row]) => row));
    const rows = SAIL_CREST.map(row => [...row].fill("."));
    for (const [column, row] of cells) rows[row - top]![column - left] = "#";
    return rows.map(row => row.join(""));
  });
  expect(drawn[1]).toEqual(SAIL_CREST);
  expect(drawn[0]).toEqual(SAIL_CREST);
});
