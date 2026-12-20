import { TOWN, standingAt } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { enqueue, speechLevel } from "./speech";

const at = (x: number, y = 0, map = TOWN.spawn.map) => ({ map, motion: standingAt({ x, y }, 0) });
const me = at(0);
test("自分と半径3マスまでを読み、距離で音を小さくする", () => {
  expect(speechLevel(true, TOWN, me, me, 0)).toBe(1);
  expect(speechLevel(true, TOWN, me, at(3), 0)).toBeCloseTo(0.3);
  expect(speechLevel(true, TOWN, me, at(3, 1), 0)).toBe(0);
});
test("別の地図と読み上げオフでは読まない", () => {
  const other = [...TOWN.maps.keys()].find(id => id !== me.map)!;
  expect(speechLevel(true, TOWN, me, at(0, 0, other), 0)).toBe(0);
  expect(speechLevel(false, TOWN, me, me, 0)).toBe(0);
});
test("待ちは新しい3件だけ残す", () => {
  const waiting = [1, 2, 3];
  enqueue(waiting, 4);
  expect(waiting).toEqual([2, 3, 4]);
});
