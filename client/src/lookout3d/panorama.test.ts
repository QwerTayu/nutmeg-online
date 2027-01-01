import { expect, test } from "vitest";
import { column, slope } from "./panorama";

test("8 枚の境と北をまたいでも、隣の画素までの角度は同じ", () => {
  const angle = (x: number) => (Math.atan((column(x).u + 0.5 - 512) / 1024) * 180) / Math.PI;
  const gap = 45 + angle(0) - angle(767);
  expect(Math.abs(gap - 360 / 6144)).toBeLessThan(0.05);
  expect(column(0).scale).toBeCloseTo(column(767).scale);
  for (const x of [0, 383, 384, 767]) {
    const { u, scale } = column(x);
    expect(u).toBeGreaterThanOrEqual(0);
    expect(u).toBeLessThan(1024);
    expect(1024 + slope(0) * scale).toBeGreaterThanOrEqual(0);
    expect(1024 + slope(1023) * scale).toBeLessThan(2048);
  }
});
