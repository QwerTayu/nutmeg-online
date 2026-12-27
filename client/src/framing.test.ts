import { describe, expect, test } from "vitest";
import { type Framing, framing } from "./framing";

// 縦持ちのスマホ（390×844 CSS px）で、1 マス 32 町 px を 44 CSS px に描く。屋外の港町は 50×50 マス、港の案内所の中は 7×11 マス。
const SCREEN = { width: 390, height: 844 };
const CSS_PER_TOWN_PX = 44 / 32;
const HARBOUR = { width: 50 * 32, height: 50 * 32 };
const OFFICE = { width: 7 * 32, height: 11 * 32 };

// Phaser のカメラと同じく、カメラの真ん中は、追う丸から followOffset を引いたところ。ただし bounds の外は映さない。
// マップの y（x）が、画面の上（左）から何 CSS px に描かれるか。
function screenAt(at: number, followed: number, offset: number, start: number, size: number, screen: number): number {
  const half = screen / 2 / CSS_PER_TOWN_PX;
  const middle = Math.min(Math.max(followed - offset, start + half), start + size - half);
  return screen / 2 + (at - middle) * CSS_PER_TOWN_PX;
}
const screenY = (y: number, followedY: number, { followOffsetY, bounds }: Framing) =>
  screenAt(y, followedY, followOffsetY, bounds.y, bounds.height, SCREEN.height);
const screenX = (x: number, followedX: number, { bounds }: Framing) => screenAt(x, followedX, 0, bounds.x, bounds.width, SCREEN.width);

describe("framing", () => {
  test("puts your avatar in the middle of the screen when nothing covers the town", () => {
    const framed = framing({ top: 0, bottom: 0 }, HARBOUR, CSS_PER_TOWN_PX, SCREEN);
    expect(screenY(400, 400, framed)).toBeCloseTo(SCREEN.height / 2);
    const { x, y, width, height } = framed.bounds;
    expect([x, y + 0, width, height]).toEqual([0, 0, HARBOUR.width, HARBOUR.height]);
  });

  // 上のつながり具合と「メニュー」の段が 30 px、下の吹き出しを打つ欄が 56 px（iPhone のホームのバーがあれば 90 px）。
  test.each([
    [30, 56],
    [77, 90],
  ])("puts your avatar in the middle of what the top row (%i px) and the bottom bar (%i px) leave uncovered", (top, bottom) => {
    const framed = framing({ top, bottom }, HARBOUR, CSS_PER_TOWN_PX, SCREEN);
    expect(screenY(400, 400, framed)).toBeCloseTo((top + SCREEN.height - bottom) / 2);
  });

  test("lets the camera go far enough that the map's last row shows just above the bottom bar", () => {
    const framed = framing({ top: 30, bottom: 56 }, HARBOUR, CSS_PER_TOWN_PX, SCREEN);
    expect(screenY(HARBOUR.height, HARBOUR.height - 16, framed)).toBeCloseTo(SCREEN.height - 56);
  });

  test("lets the camera go far enough that the map's first row shows just below the top row", () => {
    const framed = framing({ top: 30, bottom: 56 }, HARBOUR, CSS_PER_TOWN_PX, SCREEN);
    expect(screenY(0, 16, framed)).toBeCloseTo(30);
  });

  test("画面より広い部屋では、右の端の近くの出口が、右下の小さい地図に隠れない", () => {
    const room = { width: 12 * 32, height: 12 * 32 }, exit = 9.5 * 32, aside = 130;
    const seen = (width: number) => screenX(exit, exit, framing({ top: 30, bottom: 56 }, room, CSS_PER_TOWN_PX, SCREEN, width));
    expect(seen(0)).toBeGreaterThan(SCREEN.width - aside);
    expect(seen(aside) + 22).toBeLessThan(SCREEN.width - aside);
  });

  test("does not widen a map wider than the screen sideways", () => {
    const { bounds } = framing({ top: 30, bottom: 56 }, HARBOUR, CSS_PER_TOWN_PX, SCREEN);
    expect([bounds.x, bounds.width]).toEqual([0, HARBOUR.width]);
  });

  // 建物の中は画面に収まる。どこに立っていても、部屋は同じところに、欄に隠れない範囲の真ん中に描かれる。
  test.each([
    [16, 16],
    [OFFICE.width - 16, OFFICE.height - 16],
  ])("holds a room smaller than the screen still, in the middle of what the bars leave uncovered (standing at %i, %i)", (x, y) => {
    const top = 77;
    const bottom = 90;
    const framed = framing({ top, bottom }, OFFICE, CSS_PER_TOWN_PX, SCREEN);
    const roomTop = screenY(0, y, framed);
    const roomBottom = screenY(OFFICE.height, y, framed);
    expect(roomTop).toBeGreaterThan(top);
    expect(roomBottom).toBeLessThan(SCREEN.height - bottom);
    expect((roomTop + roomBottom) / 2).toBeCloseTo((top + SCREEN.height - bottom) / 2);
    expect((screenX(0, x, framed) + screenX(OFFICE.width, x, framed)) / 2).toBeCloseTo(SCREEN.width / 2);
  });
});
