import { OUTDOOR, TOWN, TOWN_JSON, type MemberId, type Presence } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { mapColors, mapPoint } from "./minimap";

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

test("角を曲がる前と後で道に沿う", () => {
  expect(mapPoint(person, 500)).toMatchObject({ x: 25.5, y: 36, area: "市場通り", inside: false });
  expect(mapPoint(person, 1500)).toMatchObject({ x: 26, y: 35.5 });
});

test("扉に着いたら屋外の扉に点を残す", () => {
  expect(mapPoint(person, 2000)).toEqual({ map: "harbor-office", x: 26, y: 35, area: "港の案内所の中", inside: true });
});
