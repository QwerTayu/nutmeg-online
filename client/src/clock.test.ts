import { expect, test } from "vitest";
import { bestClockSample } from "./clock";

test("送ってから届くまでの真ん中と町の時刻を比べる", () => {
  expect(bestClockSample(undefined, 100, 121, 107)).toEqual({ roundTrip: 21, offset: -3.5 });
});

test("往復がいちばん短い回のずれを使う", () => {
  const slow = bestClockSample(undefined, 100, 400, 102);
  const fast = bestClockSample(slow, 600, 610, 608);
  expect(bestClockSample(fast, 1100, 1400, 1102)).toEqual({ roundTrip: 10, offset: 3 });
});
