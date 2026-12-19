import { MAX_PATH_TILES, OUTDOOR, TOWN, standingAt, walk, type Tile } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { changeKeys, direction, keyPath, steps, stopTile } from "./keys";

const start = { x: 0, y: 0 };
const right = { x: 1, y: 0 };
const floor = { walkable: () => true, doors: [] };

test("まっすぐ歩き、壁の手前で止まる", () => {
  const map = { ...floor, walkable: (tile: Tile) => tile.x < 3 };
  expect(keyPath(map, start, right)).toEqual([start, right, { x: 2, y: 0 }]);
  expect(keyPath(map, { x: 2, y: 0 }, right)).toHaveLength(1);
});

test("扉の先には進まない", () => {
  const door = { tile: right, to: { map: OUTDOOR.id, tile: start } };
  expect(keyPath({ ...floor, doors: [door] }, start, right)).toEqual([start, right]);
});

test("始まりのマスも上限に数える", () => {
  expect(keyPath(floor, start, right)).toHaveLength(MAX_PATH_TILES);
});

test("後から押した向きが勝ち、繰り返しは無視し、離すと元に戻る", () => {
  const keys = changeKeys(["ArrowRight"], "KeyW", true);
  expect(direction(keys)).toEqual({ x: 0, y: -1 });
  expect(changeKeys(keys, "ArrowRight", true)).toBe(keys);
  expect(direction(changeKeys(keys, "KeyW", false))).toEqual(right);
  expect(direction(changeKeys(["KeyD"], "KeyD", false))).toBeUndefined();
});

const up = { x: 0, y: -1 };

test("後から押した上と右を交互に進み、逆向きなら後のキーだけを使う", () => {
  expect(steps(["KeyD", "ArrowUp"])).toEqual([up, right]);
  expect(steps(["KeyA", "KeyD"])).toEqual([right]);
  expect(steps(["KeyD"])).toEqual([right]);
  const path = keyPath(floor, start, up, right);
  expect(path.slice(0, 5)).toEqual([start, up, { x: 1, y: -1 }, { x: 1, y: -2 }, { x: 2, y: -2 }]);
  expect(path).toHaveLength(MAX_PATH_TILES);
});

test("壁に沿って進み、壁が途切れたら交互に進み、両方が壁か扉に着いたら止まる", () => {
  const map = { ...floor, walkable: ({ x, y }: Tile) => x <= 4 && y >= -3 && !(x < 3 && y === -2) };
  const tile = { x: 2, y: -1 };
  const door = { tile, to: { map: OUTDOOR.id, tile: start } };
  const path = [start, up, { x: 1, y: -1 }, tile];
  expect(keyPath(map, start, up, right)).toEqual([
    ...path, { x: 3, y: -1 }, { x: 3, y: -2 }, { x: 4, y: -2 }, { x: 4, y: -3 },
  ]);
  expect(keyPath({ ...map, doors: [door] }, start, up, right)).toEqual(path);
});

test("moved の前に離しても送った道の次のマスで止まる", () => {
  const { map, tile } = TOWN.spawn;
  const path = keyPath(OUTDOOR, tile, right);
  const result = walk(TOWN, { map, motion: standingAt(tile, 0) }, map, path, 0);
  if (!result.ok) throw new Error(result.reason);
  for (const now of [0, 40]) expect(stopTile(result.placed.motion, now)).toEqual({ ...tile, x: tile.x + 1 });
  expect(stopTile(result.placed.motion, 250)).toEqual(path[2]);
});
