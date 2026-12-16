import { describe, expect, test } from "vitest";
import { MAX_PATH_TILES, type Motion, type Path, positionAt, standingAt, tileAhead, validateMove } from "./motion";

const walk: Motion = {
  path: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ],
  startedAt: 1000,
  speed: 4,
};

describe("positionAt", () => {
  test("is the first tile when the walk starts", () => {
    expect(positionAt(walk, 1000)).toEqual({ x: 0, y: 0 });
  });

  test("stays on the first tile before the walk starts", () => {
    expect(positionAt(walk, 500)).toEqual({ x: 0, y: 0 });
  });

  test("interpolates between tiles at speed tiles per second", () => {
    expect(positionAt(walk, 1125)).toEqual({ x: 0.5, y: 0 });
    expect(positionAt(walk, 1375)).toEqual({ x: 1, y: 0.5 });
  });

  test("is the last tile when the walk ends", () => {
    expect(positionAt(walk, 1500)).toEqual({ x: 1, y: 1 });
  });

  test("stays on the last tile after the walk ends", () => {
    expect(positionAt(walk, 60_000)).toEqual({ x: 1, y: 1 });
  });

  test("a one-tile path stands still", () => {
    expect(positionAt(standingAt({ x: 3, y: 4 }, 0), 10_000)).toEqual({ x: 3, y: 4 });
  });
});

describe("tileAhead", () => {
  test("is the tile being walked towards", () => {
    expect(tileAhead(walk, 1125)).toEqual({ x: 1, y: 0 });
    expect(tileAhead(walk, 1300)).toEqual({ x: 1, y: 1 });
  });

  test("is the tile stood on when not walking", () => {
    expect(tileAhead(walk, 1000)).toEqual({ x: 0, y: 0 });
    expect(tileAhead(walk, 60_000)).toEqual({ x: 1, y: 1 });
  });
});

describe("validateMove", () => {
  const bounds = { width: 20, height: 14 };
  const standing = standingAt({ x: 5, y: 5 }, 0);
  const check = (path: Path, current: Motion = standing, now = 1000) =>
    validateMove({ current, path, now, bounds });

  test("accepts a 4-neighbour path from the current tile", () => {
    expect(
      check([
        { x: 5, y: 5 },
        { x: 6, y: 5 },
        { x: 6, y: 6 },
      ]),
    ).toEqual({ ok: true });
  });

  test("accepts a path that starts one tile away, including diagonally", () => {
    expect(check([{ x: 6, y: 6 }])).toEqual({ ok: true });
  });

  test("measures the start against where a walking avatar is now", () => {
    const walking: Motion = {
      path: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 3, y: 0 },
      ],
      startedAt: 0,
      speed: 4,
    };
    expect(check([{ x: 3, y: 0 }], walking, 625)).toEqual({ ok: true });
    expect(check([{ x: 0, y: 0 }], walking, 625)).toEqual({ ok: false, reason: "far-start" });
  });

  test("rejects a diagonal step", () => {
    expect(
      check([
        { x: 5, y: 5 },
        { x: 6, y: 6 },
      ]),
    ).toEqual({ ok: false, reason: "not-adjacent" });
  });

  test("rejects a step that stays on the same tile", () => {
    expect(
      check([
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ]),
    ).toEqual({ ok: false, reason: "not-adjacent" });
  });

  test("rejects a start more than one tile from the avatar", () => {
    expect(
      check([
        { x: 7, y: 5 },
        { x: 8, y: 5 },
      ]),
    ).toEqual({ ok: false, reason: "far-start" });
  });

  test("rejects a path longer than the cap", () => {
    const backAndForth = (tiles: number): Path => [
      { x: 5, y: 5 },
      ...Array.from({ length: tiles - 1 }, (_, i) => ({ x: 5 + ((i + 1) % 2), y: 5 })),
    ];
    expect(check(backAndForth(MAX_PATH_TILES))).toEqual({ ok: true });
    expect(check(backAndForth(MAX_PATH_TILES + 1))).toEqual({ ok: false, reason: "too-long" });
  });

  test("rejects a path that leaves the town", () => {
    const edge = standingAt({ x: 0, y: 0 }, 0);
    expect(
      check(
        [
          { x: 0, y: 0 },
          { x: -1, y: 0 },
        ],
        edge,
      ),
    ).toEqual({ ok: false, reason: "out-of-bounds" });
    const corner = standingAt({ x: 19, y: 13 }, 0);
    expect(
      check(
        [
          { x: 19, y: 13 },
          { x: 19, y: 14 },
        ],
        corner,
      ),
    ).toEqual({ ok: false, reason: "out-of-bounds" });
  });
});
