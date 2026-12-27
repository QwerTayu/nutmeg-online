import { describe, expect, test } from "vitest";
import {
  MAX_PATH_TILES,
  type Motion,
  type Path,
  type Point,
  type Reroute,
  WALK_SPEED, snap, walkEndsAt, validatePath, routePoint,
  positionAt,
  rerouteMove,
  standingAt,
  tileAhead,
} from "./motion";
import type { MapId, TownMap } from "./town-map";

// 文字で書いた地図。# は歩けないマス。
function mapOf(rows: readonly string[]): TownMap {
  return {
    id: "test" as MapId,
    width: rows[0]?.length ?? 0,
    height: rows.length,
    regions: [],
    doors: [],
    lots: [],
    walkable: ({ x, y }) => rows[y]?.[x] === ".",
  };
}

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

describe("rerouteMove", () => {
  const open = mapOf(Array.from({ length: 14 }, () => ".".repeat(20)));
  // x = 7 の 4〜6 行目が壁。
  const walled = mapOf(Array.from({ length: 14 }, (_, y) => (y >= 4 && y <= 6 ? ".......#............" : ".".repeat(20))));
  const T0 = 1_797_000_000_000;
  const after = (tiles: number) => (tiles / WALK_SPEED) * 1000;
  const along: Motion = {
    path: [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 7, y: 5 },
      { x: 8, y: 5 },
      { x: 9, y: 5 },
    ],
    startedAt: T0,
    speed: WALK_SPEED,
  };
  const standing = standingAt({ x: 5, y: 5 }, T0);
  const reroute = (current: Motion, now: number, path: Path) => rerouteMove({ current, path, now, map: open });
  const accepted = (result: Reroute): Motion => {
    if (!result.ok) throw new Error(`rejected: ${result.reason}`);
    return result.motion;
  };
  const expectAt = (motion: Motion, t: number, at: Point) => {
    const { x, y } = positionAt(motion, t);
    expect(x).toBeCloseTo(at.x, 5);
    expect(y).toBeCloseTo(at.y, 5);
  };
  const backAndForth = (x: number, tiles: number): Path => [
    { x, y: 5 },
    ...Array.from({ length: tiles - 1 }, (_, i) => ({ x: x + ((i + 1) % 2), y: 5 })),
  ];

  test("walks on to the tile ahead and turns there, without moving the avatar at the moment of the turn", () => {
    const now = T0 + after(1.5);
    const motion = accepted(
      reroute(along, now, [
        { x: 7, y: 5 },
        { x: 7, y: 6 },
        { x: 7, y: 7 },
      ]),
    );
    expectAt(motion, now, { x: 6.5, y: 5 });
    expectAt(motion, now + after(0.5), { x: 7, y: 5 });
    expectAt(motion, now + after(1.5), { x: 7, y: 6 });
    expectAt(motion, now + after(10), { x: 7, y: 7 });
  });

  test("walks back to the tile it has just passed and turns there, without moving the avatar at the moment of the turn", () => {
    const now = T0 + after(2.25);
    const motion = accepted(
      reroute(along, now, [
        { x: 7, y: 5 },
        { x: 7, y: 4 },
      ]),
    );
    expectAt(motion, now, { x: 7.25, y: 5 });
    expectAt(motion, now + after(0.25), { x: 7, y: 5 });
    expectAt(motion, now + after(10), { x: 7, y: 4 });
  });

  test("付け替えは前後 1 マスまで", () => {
    for (const x of [6.1875, 8.3125]) expect(reroute(along, T0 + after(2.25), [{ x, y: 5 }]).ok).toBe(false);
  });

  test("joins the path where the start tile is nearest to the avatar", () => {
    const loop: Motion = {
      path: [
        { x: 5, y: 5 },
        { x: 6, y: 5 },
        { x: 6, y: 6 },
        { x: 5, y: 6 },
        { x: 5, y: 5 },
        { x: 6, y: 5 },
      ],
      startedAt: T0,
      speed: WALK_SPEED,
    };
    const now = T0 + after(3.5);
    const motion = accepted(
      reroute(loop, now, [
        { x: 5, y: 5 },
        { x: 4, y: 5 },
      ]),
    );
    expectAt(motion, now, { x: 5, y: 5.5 });
    expectAt(motion, now + after(0.5), { x: 5, y: 5 });
    expectAt(motion, now + after(1.5), { x: 4, y: 5 });
  });

  test("starts a standing avatar from the tile it stands on", () => {
    const now = T0 + 10_000;
    const motion = accepted(
      reroute(standing, now, [
        { x: 5, y: 5 },
        { x: 6, y: 5 },
      ]),
    );
    expectAt(motion, now, { x: 5, y: 5 });
    expectAt(motion, now + after(1), { x: 6, y: 5 });
  });

  test("starts an avatar that finished its walk from the tile it stopped on", () => {
    const now = T0 + after(10);
    const motion = accepted(
      reroute(along, now, [
        { x: 9, y: 5 },
        { x: 9, y: 6 },
      ]),
    );
    expectAt(motion, now, { x: 9, y: 5 });
    expectAt(motion, now + after(1), { x: 9, y: 6 });
  });

  test("rejects a path that does not start on the current path", () => {
    expect(
      reroute(along, T0 + after(1.5), [
        { x: 7, y: 6 },
        { x: 7, y: 7 },
      ]),
    ).toEqual({ ok: false, reason: "off-path" });
    expect(reroute(standing, T0, [{ x: 6, y: 6 }])).toEqual({ ok: false, reason: "off-path" });
  });

  test("斜めも毎秒4マスで進み、途中で止まれる", () => {
    const motion = accepted(reroute(standing, T0, [{ x: 5, y: 5 }, { x: 8, y: 8 }]));
    expect(walkEndsAt(motion) - T0).toBeCloseTo(after(3 * Math.SQRT2));
    const now = T0 + 250;
    expectAt(motion, now, { x: 5 + Math.SQRT1_2, y: 5 + Math.SQRT1_2 });
    const stop = snap(positionAt(motion, now));
    expect(stop).toEqual({ x: 5.6875, y: 5.6875 });
    const stopped = accepted(reroute(motion, now, [stop]));
    expectAt(stopped, now, positionAt(motion, now));
    expectAt(stopped, now + 100, stop);
  });

  test("中心へ向かう途中も道を外れずに曲がる", () => {
    const a = { x: 5.375, y: 5.25 }, b = { x: 5, y: 5 };
    const current: Motion = { path: [a, b], startedAt: T0, speed: WALK_SPEED };
    const now = T0 + 48;
    const p = routePoint(open, current, now);
    expect(p).toEqual({ x: 5.1875, y: 5.125 });
    expectAt(accepted(reroute(current, now, [p])), now, positionAt(current, now));
    // 道のすぐ脇（1/16 マスに丸めた分）の点は受け、それより離れた点は断る。
    expect(reroute(current, now, [{ x: 5.125, y: 5.0625 }]).ok).toBe(true);
    expect(reroute(current, now, [{ x: 5.125, y: 5 }]).ok).toBe(false);
  });

  test("点の刻み、体の幅、区間の角、全長を確かめる", () => {
    expect(validatePath(open, [{ x: 2.1, y: 1 }])).toBe("off-grid");
    expect(validatePath(walled, [{ x: 6.25, y: 5 }])).toBe("blocked");
    expect(validatePath(walled, [{ x: 6, y: 4 }, { x: 7, y: 3 }])).toBe("blocked");
    expect(validatePath(open, [{ x: 0, y: 0 }, ...Array.from({ length: 8 }, (_, i) => ({ x: i % 2 ? 0 : 19, y: 0 }))])).toBe("too-long");
  });

  test("rejects a step that stays on the same tile", () => {
    expect(
      reroute(standing, T0, [
        { x: 5, y: 5 },
        { x: 5, y: 5 },
      ]),
    ).toEqual({ ok: false, reason: "duplicate" });
  });

  test("rejects a path longer than the cap", () => {
    expect(reroute(standing, T0, backAndForth(5, MAX_PATH_TILES)).ok).toBe(true);
    expect(reroute(standing, T0, backAndForth(5, MAX_PATH_TILES + 1))).toEqual({ ok: false, reason: "too-long" });
  });

  test("rejects a path that goes over the cap once joined to the current path", () => {
    const now = T0 + after(0.5);
    expect(reroute(along, now, backAndForth(6, MAX_PATH_TILES - 2)).ok).toBe(true);
    expect(reroute(along, now, backAndForth(6, MAX_PATH_TILES))).toEqual({ ok: false, reason: "too-long" });
  });

  test("rejects a path that leaves the town", () => {
    expect(
      reroute(standingAt({ x: 0, y: 0 }, T0), T0, [
        { x: 0, y: 0 },
        { x: -1, y: 0 },
      ]),
    ).toEqual({ ok: false, reason: "out-of-bounds" });
    expect(
      reroute(standingAt({ x: 19, y: 13 }, T0), T0, [
        { x: 19, y: 13 },
        { x: 19, y: 14 },
      ]),
    ).toEqual({ ok: false, reason: "out-of-bounds" });
  });

  test("rejects a path that walks through a wall", () => {
    const through: Path = [
      { x: 6, y: 5 },
      { x: 7, y: 5 },
      { x: 8, y: 5 },
    ];
    const current = standingAt({ x: 6, y: 5 }, T0);
    expect(rerouteMove({ current, path: through, now: T0, map: open }).ok).toBe(true);
    expect(rerouteMove({ current, path: through, now: T0, map: walled })).toEqual({ ok: false, reason: "blocked" });
  });

  test("accepts a path that goes around a wall", () => {
    const around: Path = [
      { x: 6, y: 5 },
      { x: 6, y: 4 },
      { x: 6, y: 3 },
      { x: 7, y: 3 },
      { x: 8, y: 3 },
      { x: 8, y: 4 },
      { x: 8, y: 5 },
    ];
    const motion = accepted(rerouteMove({ current: standingAt({ x: 6, y: 5 }, T0), path: around, now: T0, map: walled }));
    expect(motion.path).toEqual(around);
  });

  // 今の道が壁を通るのは、歩いている途中で地図が替わったときだけ。今の道に沿って戻ると壁を通るなら、断る。
  test("rejects a path that is joined to the current path across a wall", () => {
    const now = T0 + after(1.75);
    const back: Path = [
      { x: 6, y: 5 },
      { x: 6, y: 6 },
    ];
    expect(rerouteMove({ current: along, path: back, now, map: open }).ok).toBe(true);
    expect(rerouteMove({ current: along, path: back, now, map: walled })).toEqual({ ok: false, reason: "blocked" });
  });
});

test("stops at the next grid point even when the previous one is nearer", () => {
  const motion = { path: [{ x: 2, y: 1 }, { x: 0, y: 1 }], speed: 4, startedAt: 0 } as const;
  expect(routePoint({ walkable: () => true }, motion, 5, "ahead")).toEqual({ x: 1.9375, y: 1 });
});
