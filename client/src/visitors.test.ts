import { describe, expect, test } from "vitest";
import { dayLabel, jstClock, visitSpan, visitTotal } from "./visitors";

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

describe("dayLabel", () => {
  const now = Date.parse("2026-12-17T03:00:00Z"); // 日本時間 12/17 12:00
  test.each([
    ["2026-12-16T15:00:00Z", "今日"], // 日本時間 12/17 00:00
    ["2026-12-16T14:59:00Z", "きのう"], // 日本時間 12/16 23:59
    ["2026-12-15T15:00:00Z", "きのう"], // 日本時間 12/16 00:00
    ["2026-12-15T14:59:00Z", "12/15"],
    ["2026-11-30T20:00:00Z", "12/1"],
  ])("labels %s as %s", (utc, label) => {
    expect(dayLabel(Date.parse(utc), now)).toBe(label);
  });
});

describe("visitSpan", () => {
  const now = Date.parse("2026-12-17T11:45:00Z"); // 日本時間 12/17 20:45

  test("shows when the member came and left, with no day for today", () => {
    expect(visitSpan({ enteredAt: Date.parse("2026-12-17T00:05:00Z"), leftAt: Date.parse("2026-12-17T01:40:00Z") }, now)).toBe("09:05〜10:40");
  });

  test("shows いる for someone still here", () => {
    expect(visitSpan({ enteredAt: Date.parse("2026-12-17T11:30:00Z"), leftAt: null }, now)).toBe("20:30〜いる");
  });

  test("puts きのう before a visit from yesterday", () => {
    expect(visitSpan({ enteredAt: Date.parse("2026-12-16T05:00:00Z"), leftAt: Date.parse("2026-12-16T07:10:00Z") }, now)).toBe("きのう 14:00〜16:10");
  });

  test("puts the day before both times when a visit crosses midnight", () => {
    // 日本時間 12/16 23:30 から 12/17 00:20。
    expect(visitSpan({ enteredAt: Date.parse("2026-12-16T14:30:00Z"), leftAt: Date.parse("2026-12-16T15:20:00Z") }, now)).toBe("きのう 23:30〜今日 00:20");
  });

  test("puts きのう before a visit that started yesterday and is still going", () => {
    expect(visitSpan({ enteredAt: Date.parse("2026-12-16T14:30:00Z"), leftAt: null }, now)).toBe("きのう 23:30〜いる");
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
