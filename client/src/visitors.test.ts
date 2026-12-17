import { describe, expect, test } from "vitest";
import { jstClock, visitSpan, visitTotal } from "./visitors";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("jstClock", () => {
  test.each([
    ["2026-12-17T00:05:00Z", "09:05"],
    ["2026-12-17T14:59:00Z", "23:59"],
    ["2026-12-17T15:00:00Z", "00:00"],
    ["2026-12-17T15:07:59Z", "00:07"],
  ])("shows %s in Japan as %s", (utc, clock) => {
    expect(jstClock(Date.parse(utc))).toBe(clock);
  });
});

describe("visitSpan", () => {
  test("shows when the member came and left", () => {
    expect(visitSpan({ enteredAt: Date.parse("2026-12-17T00:05:00Z"), leftAt: Date.parse("2026-12-17T01:40:00Z") })).toBe("09:05〜10:40");
  });

  test("shows いる for someone still here", () => {
    expect(visitSpan({ enteredAt: Date.parse("2026-12-17T11:30:00Z"), leftAt: null })).toBe("20:30〜いる");
  });
});

describe("visitTotal", () => {
  test.each([
    [1, 20 * 1000, "これまで 1 日・合わせて 1 分未満"],
    [1, 59 * MINUTE + 59 * 1000, "これまで 1 日・合わせて 59 分"],
    [2, HOUR, "これまで 2 日・合わせて 1 時間"],
    [12, 31 * HOUR + 59 * MINUTE, "これまで 12 日・合わせて 31 時間"],
  ])("shows %i days and %i ms as %s", (days, ms, text) => {
    expect(visitTotal(days, ms)).toBe(text);
  });
});
