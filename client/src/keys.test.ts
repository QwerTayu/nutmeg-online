import { OUTDOOR, TOWN, clear, pathLength, settle, validatePath, type Tile } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { changeKeys, direction, keyPath, tapPath } from "./keys";

const start = { x: 0, y: 0 };
const right = { x: 1, y: 0 };
const floor = { walkable: ({ x, y }: Tile) => Math.abs(x) <= 2 && Math.abs(y) <= 4, doors: [] };

test("8 方向と反対のキー、繰り返し", () => {
  for (const [x, key] of [[-1, "KeyA"], [0, ""], [1, "KeyD"]] as const) {
    for (const [y, other] of [[-1, "ArrowUp"], [0, ""], [1, "ArrowDown"]] as const) {
      if (!x && !y) continue;
      expect(direction([key, other])).toEqual({ x, y });
      const p = keyPath(floor, start, { x, y }).path[1]!;
      expect(Math.sign(p.x)).toBe(x);
      expect(Math.sign(p.y)).toBe(y);
    }
  }
  const keys = changeKeys(["ArrowLeft"], "KeyD", true);
  expect(changeKeys(keys, "KeyD", true)).toBe(keys);
  expect(direction(keys)).toEqual(right);
  expect(direction(changeKeys(keys, "KeyD", false))).toEqual({ x: -1, y: 0 });
});

test("壁で止まり、斜めなら滑る", () => {
  expect(keyPath(floor, start, right).path.at(-1)).toEqual({ x: 2.1875, y: 0 });
  const { path, more } = keyPath(floor, start, { x: 1, y: 1 });
  expect(path).toContainEqual({ x: 2.1875, y: 2.1875 });
  expect(path.at(-1)).toEqual({ x: 2.1875, y: 4.1875 });
  expect(more).toBe(false);
});

test("細かい向きでも、壁ぎわまで寄ってから滑り、壁にほぼ正面から向かうときは止まる", () => {
  const { path } = keyPath(floor, start, { x: 8, y: 5 });
  expect(path[1]!.y / path[1]!.x).toBeCloseTo(5 / 8);
  expect(path.at(-1)!.x).toBeGreaterThan(2);
  expect(path.at(-1)!.y).toBe(4.1875);
  const head = keyPath(floor, start, { x: 8, y: 1 }).path.at(-1)!;
  expect(head.x).toBeGreaterThan(2);
  expect(head.y).toBeLessThan(0.5);
});

test("細かい向きの道は 12 マスで切り、続きがあると伝える", () => {
  const { path, more } = keyPath({ walkable: () => true, doors: [] }, start, { x: 8, y: 3 });
  expect(more).toBe(true);
  expect(pathLength(path)).toBeGreaterThan(11);
  expect(pathLength(path)).toBeLessThanOrEqual(12);
});

test("扉のマスで止まり、上限で切れたときだけ続ける", () => {
  const door = { tile: right, to: { map: OUTDOOR.id, tile: start } };
  expect(keyPath({ ...floor, doors: [door] }, start, right).path.at(-1)?.x).toBe(0.5);
  expect(keyPath({ walkable: () => true, doors: [] }, start, right).more).toBe(true);
});

const square = {
  ...OUTDOOR, width: 3, height: 3,
  walkable: ({ x, y }: Tile) => x >= 0 && y >= 0 && x < 3 && y < 3,
};
const goal = { x: 2, y: 2 };

test("開けた場所では小数の位置からも斜めに直進する", () => {
  for (const from of [start, { x: 3 / 16, y: 1 / 16 }]) {
    const path = tapPath(square, from, goal)!;
    expect(path).toEqual([from, goal]);
    expect(validatePath(square, path)).toBeUndefined();
  }
});

test("L 字の通路では体が壁にかからないように一度曲がる", () => {
  const map = { ...square, walkable: (p: Tile) => square.walkable(p) && (!p.y || p.x === 2) };
  const from = { x: 0, y: 3 / 16 };
  const corner = { x: 2, y: 0 };
  const path = tapPath(map, from, goal)!;
  expect(clear(map, from, goal)).toBe(false);
  expect(path).toEqual([from, corner, goal]);
  expect(clear(map, from, corner)).toBe(true);
  expect(clear(map, corner, goal)).toBe(true);
  expect(validatePath(map, path)).toBeUndefined();
  expect(tapPath(map, start, { x: 1, y: 1 })).toBeNull();
});

test("ならした後の全長が128マスまでなら送れる", () => {
  const map = { ...square, width: 130, walkable: ({ x, y }: Tile) => y === 0 && x >= 0 && x < 130 };
  const end = { x: 128, y: 0 };
  expect(tapPath(map, start, end)).toEqual([start, end]);
  expect(tapPath(map, start, { x: 129, y: 0 })).toBeNull();
});

test("途中の扉を通り過ぎても屋外にいる", () => {
  const door = { tile: { x: 1, y: 1 }, to: TOWN.spawn };
  const map = { ...square, doors: [door] };
  const town = { ...TOWN, maps: new Map([[map.id, map]]) };
  const path = tapPath(map, start, goal)!;
  expect(path).toEqual([start, goal]);
  const placed = { map: map.id, motion: { path, startedAt: 0, speed: 4 } };
  expect(settle(town, placed, 350)).toBe(placed);
  expect(settle(town, placed, 1000)).toBe(placed);
});

test("今いるマスをタップすると中心まで歩く", () => {
  const p = TOWN.spawn.tile;
  const from = { ...p, x: p.x + 0.125 };
  expect(tapPath(OUTDOOR, from, p)).toEqual([from, p]);
});
