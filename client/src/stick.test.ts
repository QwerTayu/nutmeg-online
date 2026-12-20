import { expect, test, vi } from "vitest";
import { stickDirection, stickInput } from "./stick";

const right = { x: 1, y: 0 };
const diagonal = { x: 1, y: 1 };
const at = (degrees: number, previous?: typeof right) => {
  const angle = degrees * Math.PI / 180;
  return stickDirection(30 * Math.cos(angle), 30 * Math.sin(angle), previous);
};

test("上下左右と斜めの 8 方向にそろえる", () => {
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
    if (x || y) expect(stickDirection(x * 30, y * 30)).toEqual({ x, y });
  }
});

test("境目の両側 5 度は前の向きを保つ", () => {
  expect(at(22.4)).toEqual(right);
  expect(at(22.6)).toEqual(diagonal);
  expect(at(27, right)).toEqual(right);
  expect(at(28, right)).toEqual(diagonal);
  expect(at(18, diagonal)).toEqual(diagonal);
  expect(at(17, diagonal)).toEqual(right);
  expect(at(-179, { x: -1, y: 0 })).toEqual({ x: -1, y: 0 });
});

test("14 px から歩き、10 px 未満で止まる", () => {
  expect(stickDirection(13, 0)).toBeUndefined();
  expect(stickDirection(14, 0)).toEqual(right);
  expect(stickDirection(10, 0, right)).toEqual(right);
  expect(stickDirection(9, 0, right)).toBeUndefined();
});

test("倒す、曲げる、離すときに 1 回ずつ送る", () => {
  const turn = vi.fn();
  const move = stickInput(turn);
  move(0, 0);
  move(20, 0);
  move(30, 14);
  move(30, 30);
  move(30, 25);
  move(0, 0);
  move(0, 0);
  expect(turn.mock.calls).toEqual([[right], [diagonal], [undefined]]);
});
