import { describe, expect, test } from "vitest";
import { lPath } from "./path";

describe("lPath", () => {
  test("walks across, then down, one tile at a time", () => {
    expect(lPath({ x: 1, y: 1 }, { x: 3, y: 3 })).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 3, y: 2 },
      { x: 3, y: 3 },
    ]);
  });

  test("walks left and up too", () => {
    expect(lPath({ x: 3, y: 2 }, { x: 2, y: 0 })).toEqual([
      { x: 3, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 1 },
      { x: 2, y: 0 },
    ]);
  });

  test("is just the start when the target is the start", () => {
    expect(lPath({ x: 4, y: 4 }, { x: 4, y: 4 })).toEqual([{ x: 4, y: 4 }]);
  });
});
