import { type MapId, type MemberId, type Presence, type Tile, type TownMap, standingAt } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { namesThatFit, onlineRows } from "./online";

// 10×10 の町。左の 5 列が広場、右の 5 列が通り。
const MAP: TownMap = {
  id: "test" as MapId,
  width: 10,
  height: 10,
  regions: [
    { name: "広場", bgm: "plaza", x: 0, y: 0, width: 5, height: 10 },
    { name: "通り", bgm: "street", x: 5, y: 0, width: 5, height: 10 },
  ],
  doors: [],
  lots: [],
  walkable: () => true,
};
const NOW = 1_000_000;

const id = (s: string) => s as MemberId;
const standing = (memberId: string, name: string, tile: Tile): Presence => ({
  memberId: id(memberId),
  name,
  map: MAP.id,
  motion: standingAt(tile, NOW),
});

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

  test("names the area each person is standing in", () => {
    const rows = onlineRows([standing("1", "A", { x: 1, y: 1 }), standing("2", "B", { x: 7, y: 8 })], null, NOW, MAP);
    expect(rows.map((row) => [row.name, row.area])).toEqual([
      ["A", "広場"],
      ["B", "通り"],
    ]);
  });

  test("moves a walking person into the next area once their avatar is drawn there", () => {
    // 広場の 3,3 から、通りの 6,3 まで、1 秒に 4 マスで歩く。4,3 と 5,3 の真ん中を過ぎると、丸は通りのマスに描かれる。
    const path = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }, { x: 6, y: 3 }] as const;
    const walker: Presence = { memberId: id("1"), name: "A", map: MAP.id, motion: { path, startedAt: NOW, speed: 4 } };
    const areaAt = (ms: number) => onlineRows([walker], null, NOW + ms, MAP)[0]?.area;
    expect(areaAt(0)).toBe("広場");
    expect(areaAt(370)).toBe("広場");
    expect(areaAt(380)).toBe("通り");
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
