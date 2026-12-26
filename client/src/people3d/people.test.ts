import type { MemberId, Motion } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { Crowd } from "./crowd";
import { lookOf } from "./look";
import { headingOf, turnToward } from "./people";
import { type Figure, build } from "./rig";

describe("向き", () => {
  const motion: Motion = { path: [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 4, y: 2 }], startedAt: 0, speed: 4 };

  test("進んでいる区間の向き。歩き終えたら、最後の区間の向き", () => {
    expect(headingOf(motion, 1)).toBeCloseTo(Math.PI / 2);
    expect(headingOf(motion, 2)).toBeCloseTo(Math.PI);
    expect(headingOf(motion, 3)).toBeCloseTo(Math.PI);
  });

  test("1 歩も歩いていなければ、向きは決まらない", () => {
    expect(headingOf({ ...motion, path: [{ x: 3, y: 3 }] }, 1)).toBeUndefined();
  });

  test("近い方へ回る", () => {
    expect(turnToward(3, -3, 0.5)).toBeCloseTo(3 + (2 * Math.PI - 6) / 2);
    expect(turnToward(0, 1, 1)).toBeCloseTo(1);
  });
});

test("大勢を足して消しても、部品が残らず、足りなくなった入れ物が広がる", () => {
  const ids = Array.from({ length: 20 }, (_, i) => String(583231 + i) as MemberId);
  const crowd = new Crowd();
  const figures = ids.map((id) => build(lookOf(id)));
  const parts = (list: readonly Figure[]) => list.reduce((sum, figure) => sum + figure.parts.length, 0);
  for (const figure of figures) crowd.add(figure);
  expect(crowd.mesh.instanceCount).toBe(parts(figures));
  const size = crowd.mesh.geometry.getAttribute("position").count;
  for (const figure of figures.slice(0, 15)) crowd.remove(figure);
  expect(crowd.mesh.instanceCount).toBe(parts(figures.slice(15)));
  // 出た人の跡を使い直すので、同じ人数が入り直しても、入れ物は広がらない。
  for (const id of ids.slice(0, 15)) crowd.add(build(lookOf(id)));
  expect(crowd.mesh.geometry.getAttribute("position").count).toBe(size);
});
