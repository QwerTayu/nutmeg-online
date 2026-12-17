import { type MemberId, type Presence, type Tile, type TownMap, standingAt } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { OUTSIDE_AREAS, namesThatFit, onlineRows } from "./online";

// 10×10 の町。左上に広場（0,0 から 4×4）、右下に部屋 A（6,6 から 4×4）。ほかのマスはどの区画でもない。
const MAP: TownMap = {
  width: 10,
  height: 10,
  regions: [
    { name: "広場", kind: "plaza", x: 0, y: 0, width: 4, height: 4 },
    { name: "部屋A", kind: "room", x: 6, y: 6, width: 4, height: 4 },
  ],
  structures: { tower: { x: 0, y: 0, width: 1, height: 1 }, monitor: { x: 1, y: 0, width: 1, height: 1 } },
  spawn: { x: 2, y: 2 },
  walkable: () => true,
};
const NOW = 1_000_000;

const id = (s: string) => s as MemberId;
const standing = (memberId: string, name: string, tile: Tile): Presence => ({ memberId: id(memberId), name, motion: standingAt(tile, NOW) });

describe("onlineRows", () => {
  test("lists everyone in town with yourself first and the others in name order", () => {
    const rows = onlineRows(
      [standing("3", "さくら", { x: 1, y: 1 }), standing("1", "あおい", { x: 1, y: 2 }), standing("2", "わたし", { x: 2, y: 2 })],
      id("2"),
      NOW,
      MAP,
    );
    expect(rows.map((row) => [row.name, row.you])).toEqual([
      ["わたし", true],
      ["あおい", false],
      ["さくら", false],
    ]);
  });

  test("names the area each person is standing in, and a common name for tiles outside every area", () => {
    const rows = onlineRows([standing("1", "A", { x: 1, y: 1 }), standing("2", "B", { x: 7, y: 8 }), standing("3", "C", { x: 5, y: 5 })], null, NOW, MAP);
    expect(rows.map((row) => [row.name, row.area])).toEqual([
      ["A", "広場"],
      ["B", "部屋A"],
      ["C", OUTSIDE_AREAS],
    ]);
  });

  test("moves a walking person into the next area once their avatar is drawn there", () => {
    // 広場の端（3,3）から部屋 A の角（6,6）の手前まで、1 秒に 4 マスで歩く。
    const path = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }, { x: 6, y: 3 }, { x: 6, y: 4 }, { x: 6, y: 5 }, { x: 6, y: 6 }] as const;
    const walker: Presence = { memberId: id("1"), name: "A", motion: { path, startedAt: NOW, speed: 4 } };
    const areaAt = (ms: number) => onlineRows([walker], null, NOW + ms, MAP)[0]?.area;
    expect(areaAt(0)).toBe("広場");
    expect(areaAt(750)).toBe(OUTSIDE_AREAS);
    expect(areaAt(1500)).toBe("部屋A");
  });

  test("gives the same person the same colour wherever they stand", () => {
    const [first] = onlineRows([standing("583231", "A", { x: 1, y: 1 })], null, NOW, MAP);
    const [again] = onlineRows([standing("583231", "A", { x: 8, y: 8 })], null, NOW, MAP);
    expect(first?.hue).toBe(again?.hue);
    expect(first?.hue).toBeGreaterThanOrEqual(0);
    expect(first?.hue).toBeLessThan(360);
  });

  test("is empty before the town has sent anyone", () => {
    expect(onlineRows([], null, NOW, MAP)).toEqual([]);
  });
});

describe("namesThatFit", () => {
  test("shows every name when they all fit, without room for the 'others' marker", () => {
    expect(namesThatFit([60, 60, 60], 180, 50)).toBe(3);
  });

  test("leaves room for the 'others' marker when not every name fits", () => {
    expect(namesThatFit([60, 60, 60, 60], 200, 50)).toBe(2);
  });

  test("can show no name at all when even the first one does not fit beside the marker", () => {
    expect(namesThatFit([200, 60], 120, 50)).toBe(0);
  });
});
