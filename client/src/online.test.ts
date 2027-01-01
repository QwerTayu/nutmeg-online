import { type MapId, type MemberId, type Presence, type Tile, type Town, type TownMap, standingAt } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { type OnlineRow, membersKey, namesThatFit, onlineRows } from "./online";

// 10×10 の町。左の 5 列が広場、右の 5 列が通り。通りの 9,9 が、3×3 の店の扉で、店の中の 1,1 に入る。
const MAP: TownMap = {
  id: "out" as MapId,
  width: 10,
  height: 10,
  regions: [
    { name: "広場", bgm: "plaza", x: 0, y: 0, width: 5, height: 10 },
    { name: "通り", bgm: "street", x: 5, y: 0, width: 5, height: 10 },
  ],
  doors: [{ tile: { x: 9, y: 9 }, to: { map: "shop" as MapId, tile: { x: 1, y: 1 } } }],
  lots: [],
  walkable: () => true,
};
const SHOP: TownMap = {
  id: "shop" as MapId,
  width: 3,
  height: 3,
  regions: [{ name: "店", bgm: "shop", x: 0, y: 0, width: 3, height: 3 }],
  doors: [{ tile: { x: 1, y: 2 }, to: { map: MAP.id, tile: { x: 9, y: 8 } } }],
  lots: [],
  walkable: () => true,
};
const TOWN: Town = {
  layout: 1,
  maps: new Map([
    [MAP.id, MAP],
    [SHOP.id, SHOP],
  ]),
  spawn: { map: MAP.id, tile: { x: 0, y: 0 } },
  berth: { x: 0, y: 0, width: 1, height: 1 },
  structures: { tower: { x: 0, y: 0, width: 1, height: 1 }, monitor: { x: 1, y: 0, width: 1, height: 1 } },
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
      TOWN,
    );
    expect(rows.map((row) => [row.name, row.you])).toEqual([
      ["わたし", true],
      ["あおい", false],
      ["さくら", false],
    ]);
  });

  test("names the area each person is standing in", () => {
    const rows = onlineRows([standing("1", "A", { x: 1, y: 1 }), standing("2", "B", { x: 7, y: 8 })], null, NOW, TOWN);
    expect(rows.map((row) => [row.name, row.area])).toEqual([
      ["A", "広場"],
      ["B", "通り"],
    ]);
  });

  test("moves a walking person into the next area once their avatar is drawn there", () => {
    // 広場の 3,3 から、通りの 6,3 まで、1 秒に 4 マスで歩く。4,3 と 5,3 の真ん中を過ぎると、丸は通りのマスに描かれる。
    const path = [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }, { x: 6, y: 3 }] as const;
    const walker: Presence = { memberId: id("1"), name: "A", map: MAP.id, motion: { path, startedAt: NOW, speed: 4 } };
    const areaAt = (ms: number) => onlineRows([walker], null, NOW + ms, TOWN)[0]?.area;
    expect(areaAt(0)).toBe("広場");
    expect(areaAt(370)).toBe("広場");
    expect(areaAt(380)).toBe("通り");
  });

  test("lists someone who has walked through a door in the area inside, and back outside once they come out", () => {
    const toDoor: Presence = { memberId: id("1"), name: "A", map: MAP.id, motion: { path: [{ x: 9, y: 8 }, { x: 9, y: 9 }], startedAt: NOW, speed: 4 } };
    expect(onlineRows([toDoor], null, NOW + 200, TOWN)[0]?.area).toBe("通り");
    expect(onlineRows([toDoor], null, NOW + 250, TOWN)[0]?.area).toBe("店");
    const out: Presence = { memberId: id("1"), name: "A", map: SHOP.id, motion: { path: [{ x: 1, y: 1 }, { x: 1, y: 2 }], startedAt: NOW, speed: 4 } };
    expect(onlineRows([out], null, NOW + 250, TOWN)[0]?.area).toBe("通り");
  });

  test("gives the same person the same colour wherever they stand", () => {
    const [first] = onlineRows([standing("583231", "A", { x: 1, y: 1 })], null, NOW, TOWN);
    const [again] = onlineRows([standing("583231", "A", { x: 8, y: 8 })], null, NOW, TOWN);
    expect(first?.hue).toBe(again?.hue);
    expect(first?.hue).toBeGreaterThanOrEqual(0);
    expect(first?.hue).toBeLessThan(360);
  });

  test("is empty before the town has sent anyone", () => {
    expect(onlineRows([], null, NOW, TOWN)).toEqual([]);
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

describe("membersKey", () => {
  const row = (memberId: string, area: string, bot = false): OnlineRow => ({
    memberId: memberId as MemberId,
    name: memberId,
    ...(bot ? { bot: true as const } : {}),
    hue: 0,
    you: false,
    area,
  });

  test("does not change when someone only walks to another area", () => {
    expect(membersKey([row("a", "広場"), row("b", "通り")])).toBe(membersKey([row("a", "通り"), row("b", "広場")]));
  });

  test("does not depend on the order of the rows", () => {
    expect(membersKey([row("a", "広場"), row("b", "広場")])).toBe(membersKey([row("b", "広場"), row("a", "広場")]));
  });

  test("changes when someone comes or leaves", () => {
    expect(membersKey([row("a", "広場")])).not.toBe(membersKey([row("a", "広場"), row("b", "広場")]));
  });

  test("ignores bots, which come and go on their own", () => {
    expect(membersKey([row("a", "広場"), row("bot-1", "広場", true)])).toBe(membersKey([row("a", "広場")]));
  });
});

test("いた建物がなくなった人も、区画を空にして一覧に残す", () => {
  const person: Presence = { memberId: "1" as MemberId, name: "旅人", map: "gone" as MapId, motion: standingAt({ x: 1, y: 1 }, 0) };
  expect(onlineRows([person], null, 0, TOWN)).toMatchObject([{ name: "旅人", area: "" }]);
});
