import { SAY_SHOWN_MS, STAMP_SHOWN_MS } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { fade, stampScale } from "./talk-time";

test("a bubble stays solid, thins out just before its time is up, and is gone at the end", () => {
  expect([0, 5000, 9600].map((age) => fade(age, SAY_SHOWN_MS))).toEqual([1, 1, 1]);
  expect(fade(9800, SAY_SHOWN_MS)).toBeCloseTo(0.5);
  expect([10_000, 60_000].map((age) => fade(age, SAY_SHOWN_MS))).toEqual([0, 0]);
  expect(fade(STAMP_SHOWN_MS, STAMP_SHOWN_MS)).toBe(0);
});

test("a stamp grows to full size and stays there, even when the clocks disagree a little", () => {
  expect(stampScale(-50)).toBe(0.6);
  expect(stampScale(0)).toBe(0.6);
  expect(stampScale(75)).toBeCloseTo(0.8);
  expect([150, 5000].map(stampScale)).toEqual([1, 1]);
});
