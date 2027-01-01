import { mapOf, withBuildings, workshopAt, OUTDOOR, TOWN, TOWN_JSON, type MapId, type MemberId, type Presence } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { mapColors, mapPoint, mapTarget } from "./minimap";

test("海、建物、鐘楼、モニターを別の色で塗る", () => {
  const colors = mapColors(OUTDOOR, TOWN_JSON.town, TOWN.structures);
  expect(colors).toHaveLength(OUTDOOR.width * OUTDOOR.height);
  expect(colors).not.toContain("#808080");
  const at = (x: number, y: number) => colors[y * OUTDOOR.width + x];
  expect([at(0, 49), at(25, 31), at(16, 15), at(23, 18)]).toEqual(["#468ccb", "#aa4e3a", "#796956", "#394053"]);
});

const person: Presence = {
  memberId: "1" as MemberId, name: "旅人", map: OUTDOOR.id,
  motion: { startedAt: 0, speed: 1, path: [{ x: 25, y: 36 }, { x: 26, y: 36 }, { x: 26, y: 35 }] },
};

test("鐘楼のどちらの階でも町の扉に点を置き、敷地を押すと扉の前に着く", () => {
  const town = withBuildings(TOWN, 4, []);
  const door = mapOf(town, OUTDOOR.id).doors.find(d => d.to.map === "belfry")!;
  const up = mapOf(town, door.to.map).doors.find(d => d.to.map === "belfry-top")!;
  for (const { to } of [door, up]) {
    const motion = { ...person.motion, path: [to.tile] as const };
    expect(mapPoint({ ...person, map: to.map, motion }, 0, town)).toMatchObject({ x: 17, y: 18, inside: true });
  }
  expect(mapTarget({ x: 16, y: 15 }, town)).toEqual({ x: 17, y: 19 });
});

test("闘技場の中では門に点を置き、地図で闘技場を押すと門の前へ行く", () => {
  const motion: Presence["motion"] = { ...person.motion, path: [{ x: 18, y: 10 }, { x: 18, y: 9 }] };
  expect(mapPoint({ ...person, motion }, 2000)).toEqual({ map: "arena", x: 18, y: 9, area: "円形闘技場の中", inside: true });
  expect(mapTarget({ x: 18, y: 5 })).toEqual({ x: 18, y: 10 });
});

test("図書館の中では扉に点を置き、地図で図書館を押すと扉の前へ行く", () => {
  const motion: Presence["motion"] = { ...person.motion, path: [{ x: 38, y: 22 }, { x: 38, y: 21 }] };
  expect(mapPoint({ ...person, motion }, 2000)).toEqual({ map: "library", x: 38, y: 21, area: "図書館の中", inside: true });
  expect(mapTarget({ x: 40, y: 17 })).toEqual({ x: 41, y: 18 });
  expect(mapTarget({ x: 36, y: 18 })).toEqual({ x: 38, y: 22 });
});

test("市場の中では扉に点を置き、地図で市場を押すと扉の前へ行く", () => {
  const motion: Presence["motion"] = { ...person.motion, path: [{ x: 28, y: 43 }, { x: 28, y: 42 }] };
  expect(mapPoint({ ...person, motion }, 2000)).toEqual({ map: "market", x: 28, y: 42, area: "市場・商館の中", inside: true });
  expect(mapTarget({ x: 31, y: 40 })).toEqual({ x: 31, y: 43 });
  expect(mapTarget({ x: 28, y: 42 }, TOWN, { x: 23, y: 43 })).toEqual({ x: 25, y: 43 });
});

test("地図の点は角の前後で今いるマスに置く", () => {
  expect(mapPoint(person, 500)).toMatchObject({ x: 26, y: 36, area: "市場通り", inside: false });
  expect(mapPoint(person, 1500)).toMatchObject({ x: 26, y: 36 });
});

test("扉に着いたら屋外の扉に点を残す", () => {
  expect(mapPoint(person, 2000)).toEqual({ map: "harbor-office", x: 26, y: 35, area: "港の案内所の中", inside: true });
});

test("案内所は扉の前、工房や鐘楼、海は近くの地面を選ぶ", () => {
  expect(mapTarget({ x: 26, y: 35 })).toEqual({ x: 26, y: 36 });
  for (const tap of [{ x: 46, y: 16 }, { x: 16, y: 15 }, { x: 0, y: 49 }]) {
    const target = mapTarget(tap);
    expect(OUTDOOR.walkable(target)).toBe(true);
    expect(OUTDOOR.doors.map(d => d.tile)).not.toContainEqual(target);
    const distance = (p: typeof tap) => Math.abs(p.x - tap.x) + Math.abs(p.y - tap.y);
    for (let y = 0; y < OUTDOOR.height; y++) {
      for (let x = 0; x < OUTDOOR.width; x++) {
        if (distance({ x, y }) < distance(target)) expect(OUTDOOR.walkable({ x, y })).toBe(false);
      }
    }
  }
});

test("空き区画は押したマスまで歩く", () => {
  expect(mapTarget({ x: 45, y: 30 })).toEqual({ x: 45, y: 30 });
});

test("工房を押すと南の扉の前で止まる", () => {
  const shop = workshopAt({ members: 5, plot: 4, name: "例", color: "#123456", kind: "PJ" }, 0);
  expect(mapTarget({ x: 45, y: 30 }, withBuildings(TOWN, 0, [shop]))).toEqual({ x: 46, y: 33 });
});

test.each([["belfry", 3], ["belfry-top", 3], ["workshop-4", 5]] as const)("町にない %s にいる人の場所は、投げずに undefined にする", (map, stage) => {
  const motion = { ...person.motion, path: [{ x: 0, y: 0 }] as const };
  expect(mapPoint({ ...person, map: map as MapId, motion }, 0, withBuildings(TOWN, stage, []))).toBeUndefined();
});
