import { describe, expect, test } from "vitest";
import { clampScroll, moreBelow, scrollAfterAddedAbove, scrollThumb } from "./scroll";

// 窓の高さ 40、中身の高さ 100 のモニター。いちばん下まで読むと offset は 60。
const VIEW = 40;
const CONTENT = 100;

describe("clampScroll", () => {
  test("keeps the offset between the top and the point where the last line sits at the bottom of the window", () => {
    expect(clampScroll(-10, CONTENT, VIEW)).toBe(0);
    expect(clampScroll(25, CONTENT, VIEW)).toBe(25);
    expect(clampScroll(500, CONTENT, VIEW)).toBe(60);
  });

  test("does not scroll at all when the content fits in the window", () => {
    expect(clampScroll(10, 30, VIEW)).toBe(0);
  });
});

describe("scrollAfterAddedAbove", () => {
  test("shows the new item when the reader is at the top", () => {
    expect(scrollAfterAddedAbove(0, 20, CONTENT + 20, VIEW)).toBe(0);
  });

  test("keeps the lines the reader was reading in place when they had scrolled down", () => {
    expect(scrollAfterAddedAbove(30, 20, CONTENT + 20, VIEW)).toBe(50);
  });

  test("stays within the content when old items drop off the bottom at the same time", () => {
    // 20 足され、下の古い速報が 30 消えて、中身は 90 になった。いちばん下を読んでいた。
    expect(scrollAfterAddedAbove(60, 20, 90, VIEW)).toBe(50);
  });
});

describe("scrollThumb", () => {
  test("has no thumb when the content fits", () => {
    expect(scrollThumb(0, VIEW, VIEW)).toBeNull();
  });

  test("is as tall as the visible share of the content and moves from the top to the bottom of the window", () => {
    expect(scrollThumb(0, CONTENT, VIEW)).toEqual({ top: 0, height: 0.4 });
    const bottom = scrollThumb(60, CONTENT, VIEW);
    expect(bottom && bottom.top + bottom.height).toBeCloseTo(1);
  });

  test("stays tall enough to see when the content is very long", () => {
    expect(scrollThumb(0, 4000, VIEW)?.height).toBeGreaterThanOrEqual(0.15);
  });
});

describe("moreBelow", () => {
  test("is true until the last line is in the window", () => {
    expect(moreBelow(0, CONTENT, VIEW)).toBe(true);
    expect(moreBelow(59, CONTENT, VIEW)).toBe(true);
    expect(moreBelow(60, CONTENT, VIEW)).toBe(false);
  });

  test("is false when the content fits", () => {
    expect(moreBelow(0, 30, VIEW)).toBe(false);
  });
});
