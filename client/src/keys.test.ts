import { MAX_PATH_TILES, OUTDOOR, type Tile } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { changeKeys, direction, straightPath } from "./keys";

const start = { x: 0, y: 0 };
const right = { x: 1, y: 0 };
const floor = { walkable: () => true, doors: [] };

test("まっすぐ歩き、壁の手前で止まる", () => {
  const map = { ...floor, walkable: (tile: Tile) => tile.x < 3 };
  expect(straightPath(map, start, right)).toEqual([start, right, { x: 2, y: 0 }]);
  expect(straightPath(map, { x: 2, y: 0 }, right)).toHaveLength(1);
});

test("扉の先には進まない", () => {
  const door = { tile: right, to: { map: OUTDOOR.id, tile: start } };
  expect(straightPath({ ...floor, doors: [door] }, start, right)).toEqual([start, right]);
});

test("始まりのマスも上限に数える", () => {
  expect(straightPath(floor, start, right)).toHaveLength(MAX_PATH_TILES);
});

test("後から押した向きが勝ち、繰り返しは無視し、離すと元に戻る", () => {
  const keys = changeKeys(["ArrowRight"], "KeyW", true);
  expect(direction(keys)).toEqual({ x: 0, y: -1 });
  expect(changeKeys(keys, "ArrowRight", true)).toBe(keys);
  expect(direction(changeKeys(keys, "KeyW", false))).toEqual(right);
  expect(direction(changeKeys(["KeyD"], "KeyD", false))).toBeUndefined();
});
