import { TOWN_BOUNDS, standingAt, validateMove } from "@nutmeg/shared";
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

  test("the server accepts the path between the far corners of the town", () => {
    const from = { x: 0, y: 0 };
    const to = { x: TOWN_BOUNDS.width - 1, y: TOWN_BOUNDS.height - 1 };
    const path = lPath(from, to);
    expect(path.at(-1)).toEqual(to);
    expect(validateMove({ current: standingAt(from, 0), path, now: 0, bounds: TOWN_BOUNDS })).toEqual({ ok: true });
  });
});
