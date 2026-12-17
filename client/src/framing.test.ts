import { describe, expect, test } from "vitest";
import { type Framing, framing } from "./framing";

// 縦持ちのスマホ（390×844 CSS px）で、1 マス 32 町 px を 44 CSS px に描く。町は 40×30 マス。
const SCREEN_H = 844;
const CSS_PER_TOWN_PX = 44 / 32;
const TOWN = { width: 40 * 32, height: 30 * 32 };

// Phaser のカメラと同じく、カメラの真ん中は、追う丸から followOffset を引いたところ。ただし bounds の外は映さない。
// 町の y が、画面の上から何 CSS px に描かれるか。
function screenY(townY: number, followedY: number, { followOffsetY, bounds }: Framing): number {
  const half = SCREEN_H / 2 / CSS_PER_TOWN_PX;
  const middle = Math.min(Math.max(followedY - followOffsetY, bounds.y + half), bounds.y + bounds.height - half);
  return SCREEN_H / 2 + (townY - middle) * CSS_PER_TOWN_PX;
}

describe("framing", () => {
  test("puts your avatar in the middle of the screen when nothing covers the town", () => {
    const framed = framing({ top: 0, bottom: 0 }, TOWN, CSS_PER_TOWN_PX);
    expect(screenY(400, 400, framed)).toBeCloseTo(SCREEN_H / 2);
    const { x, y, width, height } = framed.bounds;
    expect([x, y + 0, width, height]).toEqual([0, 0, TOWN.width, TOWN.height]);
  });

  // 上のつながり具合と「メニュー」の段が 30 px、下の吹き出しを打つ欄が 56 px（iPhone のホームのバーがあれば 90 px）。
  test.each([
    [30, 56],
    [77, 90],
  ])("puts your avatar in the middle of what the top row (%i px) and the bottom bar (%i px) leave uncovered", (top, bottom) => {
    const framed = framing({ top, bottom }, TOWN, CSS_PER_TOWN_PX);
    expect(screenY(400, 400, framed)).toBeCloseTo((top + SCREEN_H - bottom) / 2);
  });

  test("lets the camera go far enough that the town's last row shows just above the bottom bar", () => {
    const framed = framing({ top: 30, bottom: 56 }, TOWN, CSS_PER_TOWN_PX);
    expect(screenY(TOWN.height, TOWN.height - 16, framed)).toBeCloseTo(SCREEN_H - 56);
  });

  test("lets the camera go far enough that the town's first row shows just below the top row", () => {
    const framed = framing({ top: 30, bottom: 56 }, TOWN, CSS_PER_TOWN_PX);
    expect(screenY(0, 16, framed)).toBeCloseTo(30);
  });

  test("does not widen the town sideways", () => {
    const { bounds } = framing({ top: 30, bottom: 56 }, TOWN, CSS_PER_TOWN_PX);
    expect([bounds.x, bounds.width]).toEqual([0, TOWN.width]);
  });
});
