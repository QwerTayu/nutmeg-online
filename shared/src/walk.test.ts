import { describe, expect, test } from "vitest";
import { type Motion, type Path, type Placed, type Tile, restingSpot, settle, standingAt } from "./motion";
import type { Door, MapId, Town, TownMap } from "./town-map";
import { receivedWalk, walk } from "./walk";

// 外（5×3）の右の端の真ん中に扉があり、部屋（3×3）の下の真ん中に、外の扉の左のマスへ戻る扉がある。
const OUT = "out" as MapId;
const ROOM = "room" as MapId;
const OUT_DOOR: Door = { tile: { x: 4, y: 1 }, to: { map: ROOM, tile: { x: 1, y: 1 } } };
const ROOM_DOOR: Door = { tile: { x: 1, y: 2 }, to: { map: OUT, tile: { x: 3, y: 1 } } };

function mapFrom(id: MapId, rows: readonly string[], doors: readonly Door[]): TownMap {
  return { id, width: rows[0]?.length ?? 0, height: rows.length, regions: [], doors, lots: [], walkable: ({ x, y }) => rows[y]?.[x] === "." };
}

const TOWN: Town = {
  layout: 1,
  maps: new Map([
    [OUT, mapFrom(OUT, [".....", ".....", "....."], [OUT_DOOR])],
    [ROOM, mapFrom(ROOM, ["...", "...", "..."], [ROOM_DOOR])],
  ]),
  spawn: { map: OUT, tile: { x: 0, y: 1 } },
  berth: { x: 0, y: 0, width: 1, height: 1 },
  structures: { tower: { x: 0, y: 0, width: 1, height: 1 }, monitor: { x: 1, y: 0, width: 1, height: 1 } },
};

const walking = (map: MapId, path: Path, startedAt = 0): Placed => ({ map, motion: { path, startedAt, speed: 4 } });
const row = (y: number, ...xs: number[]): Path => {
  const [first, ...rest] = xs.map((x): Tile => ({ x, y }));
  if (first === undefined) throw new Error("マスがない");
  return [first, ...rest];
};
// 2,1 から扉（4,1）まで 2 マス。4 マス/秒なので、500 ms で着く。
const TO_DOOR = walking(OUT, row(1, 2, 3, 4));

describe("settle", () => {
  test("keeps someone walking to a door on the map they are walking on", () => {
    expect(settle(TOWN, TO_DOOR, 499)).toBe(TO_DOOR);
  });

  test("puts someone who has walked onto a door inside, standing there from the moment they arrived", () => {
    const inside: Placed = { map: ROOM, motion: standingAt({ x: 1, y: 1 }, 500) };
    expect(settle(TOWN, TO_DOOR, 500)).toEqual(inside);
    expect(settle(TOWN, TO_DOOR, 60_000)).toEqual(inside);
  });

  test("does not take someone through a door they only walk over", () => {
    const over = walking(OUT, [
      { x: 4, y: 0 },
      { x: 4, y: 1 },
      { x: 4, y: 2 },
    ]);
    expect(settle(TOWN, over, 60_000)).toBe(over);
  });

  test("takes someone standing on a door through it", () => {
    expect(settle(TOWN, { map: OUT, motion: standingAt(OUT_DOOR.tile, 100) }, 100)).toEqual({
      map: ROOM,
      motion: standingAt({ x: 1, y: 1 }, 100),
    });
  });

  test("brings someone back out through the room's door, to the tile in front of the outside door", () => {
    const out = walking(ROOM, [
      { x: 1, y: 1 },
      { x: 1, y: 2 },
    ]);
    expect(settle(TOWN, out, 250)).toEqual({ map: OUT, motion: standingAt({ x: 3, y: 1 }, 250) });
  });
});

describe("restingSpot", () => {
  test("is the other side of a door", () => {
    expect(restingSpot(TOWN, { map: OUT, tile: OUT_DOOR.tile })).toEqual(OUT_DOOR.to);
  });

  test("is the tile itself anywhere else", () => {
    const spot = { map: OUT, tile: { x: 3, y: 1 } };
    expect(restingSpot(TOWN, spot)).toEqual(spot);
  });
});

describe("walk", () => {
  const motionOf = (result: ReturnType<typeof walk>): Motion | undefined => (result.ok ? result.placed.motion : undefined);

  test("rests someone whose path ends on a door on the other side of it", () => {
    const result = walk(TOWN, { map: OUT, motion: standingAt({ x: 2, y: 1 }, 0) }, OUT, row(1, 2, 3, 4), 0);
    expect(result).toEqual({ ok: true, placed: { map: OUT, motion: { path: row(1, 2, 3, 4), startedAt: 0, speed: 4 } }, rest: OUT_DOOR.to });
  });

  test("rests someone on the last tile of a path that ends anywhere else", () => {
    const result = walk(TOWN, { map: OUT, motion: standingAt({ x: 2, y: 1 }, 0) }, OUT, row(1, 2, 1, 0), 0);
    expect(result.ok && result.rest).toEqual({ map: OUT, tile: { x: 0, y: 1 } });
  });

  test("checks the path on the map someone has gone into", () => {
    const result = walk(TOWN, TO_DOOR, ROOM, [{ x: 1, y: 1 }, { x: 1, y: 0 }], 1000);
    expect(result.ok && result.placed.map).toBe(ROOM);
    expect(motionOf(result)?.path).toEqual([{ x: 1, y: 1 }, { x: 1, y: 0 }]);
  });

  test("refuses a path drawn on the outside once someone has gone in", () => {
    expect(walk(TOWN, TO_DOOR, OUT, row(1, 4, 3), 1000)).toEqual({ ok: false, reason: "other-map" });
  });

  test("refuses a path drawn inside while someone is still walking to the door", () => {
    expect(walk(TOWN, TO_DOOR, ROOM, [{ x: 1, y: 1 }, { x: 1, y: 0 }], 200)).toEqual({ ok: false, reason: "other-map" });
  });

  test("keeps checking the path on the outside while someone is still walking to the door", () => {
    const result = walk(TOWN, TO_DOOR, OUT, row(1, 3, 2), 200);
    expect(result.ok && result.placed.map).toBe(OUT);
  });

  test("checks the path against the walls of the map someone is on", () => {
    const inside: Placed = { map: ROOM, motion: standingAt({ x: 1, y: 1 }, 0) };
    expect(walk(TOWN, inside, ROOM, [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }], 0)).toEqual({ ok: false, reason: "out-of-bounds" });
  });
});

test("扉の中心まで行かずに止まってもくぐる", () => {
  const placed = walking(OUT, row(1, 3, 3.75));
  expect(settle(TOWN, placed, 187).map).toBe(OUT);
  expect(settle(TOWN, placed, 188).map).toBe(ROOM);
});

describe("receivedWalk", () => {
  test.each([
    [800, 800], [500, 500], [499, 1000], [1001, 1000], [undefined, 1000],
  ])("uses the decision time %s only within the last 500 ms", (decidedAt, expected) => {
    const move = { map: OUT, path: row(1, 0, 1), ...(decidedAt === undefined ? {} : { decidedAt }) };
    const result = receivedWalk(TOWN, walking(OUT, row(1, 0)), move, 1000);
    expect(result.walked).toMatchObject({ ok: true, placed: { motion: { startedAt: expected } } });
  });

  test("falls back to receipt time for a decision before the previous move", () => {
    const move = { map: OUT, path: row(1, 0, 1), decidedAt: 800 };
    expect(receivedWalk(TOWN, walking(OUT, row(1, 0)), move, 1000, 801).at).toBe(1000);
  });

  test("checks the join before the walker has gone another 1.2 tiles", () => {
    const current = walking(OUT, row(1, 0, 3));
    const move = { map: OUT, path: row(1, 1), decidedAt: 250 };
    expect(walk(TOWN, current, OUT, move.path, 550).ok).toBe(false);
    expect(receivedWalk(TOWN, current, move, 550).walked.ok).toBe(true);
  });
});
