import { OUTDOOR, TOWN, type Tile } from "@nutmeg/shared";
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

test("扉のマスで止まり、上限で切れたときだけ続ける", () => {
  const door = { tile: right, to: { map: OUTDOOR.id, tile: start } };
  expect(keyPath({ ...floor, doors: [door] }, start, right).path.at(-1)?.x).toBe(0.5);
  expect(keyPath({ walkable: () => true, doors: [] }, start, right).more).toBe(true);
});

test("タップでは今の位置から中心までを足す", () => {
  const p = TOWN.spawn.tile;
  const from = { ...p, x: p.x + 0.125 };
  expect(tapPath(OUTDOOR, from, p)).toEqual([from, p]);
});
