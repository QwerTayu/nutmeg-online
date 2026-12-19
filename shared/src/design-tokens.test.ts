import { describe, expect, test } from "vitest";
import { COLOR_ROLES, EFFECT, LAYOUT, PALETTE, colorNumber, roleHex, roleNumber, worldScaleFor } from "./design-tokens";

describe("PALETTE", () => {
  test("has 32 colors, all #rrggbb", () => {
    const hexes = Object.values(PALETTE);
    expect(hexes).toHaveLength(32);
    for (const hex of hexes) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  // DIRECTION.md: 純黒・純白は使わない。
  test("has no pure black or pure white", () => {
    expect(Object.values(PALETTE)).not.toContain("#000000");
    expect(Object.values(PALETTE)).not.toContain("#ffffff");
  });

  test("keeps six reserved slots for the player, with no role assigned", () => {
    const reserved = Object.keys(PALETTE).filter((name) => name.startsWith("reserved-"));
    expect(reserved).toHaveLength(6);
    for (const name of reserved) expect(Object.values(COLOR_ROLES)).not.toContain(name);
  });
});

describe("COLOR_ROLES", () => {
  test("every role points at a palette color", () => {
    for (const color of Object.values(COLOR_ROLES)) expect(PALETTE).toHaveProperty(color);
  });
});

describe("colors", () => {
  test("colorNumber turns #rrggbb into 0xRRGGBB", () => {
    expect(colorNumber("ink-deep")).toBe(0x1e1c2a);
    expect(roleNumber("surface-panel")).toBe(0x2e2c3f);
    expect(roleHex("accent")).toBe(PALETTE["accent-gold"]);
  });
});

describe("worldScaleFor", () => {
  // 幅 360px 以上は 3 倍（1 タイル 48 CSS px）、360px 未満は 2 倍（32 CSS px）。
  test.each([
    [320, 2],
    [359, 2],
    [360, 3],
    [390, 3],
    [1440, 3],
  ])("width %i gives scale %i", (width, scale) => {
    expect(worldScaleFor(width)).toBe(scale);
  });

  test("always gives whole tiles, and a 390px phone fits the 8-tile plaza row", () => {
    for (const width of [320, 359, 360, 390, 1440]) expect(Number.isInteger(worldScaleFor(width) * LAYOUT.tilePx)).toBe(true);
    expect(8 * LAYOUT.tilePx * worldScaleFor(390)).toBeLessThanOrEqual(390);
  });
});

describe("EFFECT", () => {
  test("keeps alphas within 0..1", () => {
    for (const [key, value] of Object.entries(EFFECT)) {
      if (key.endsWith("Alpha")) expect(value).toBeGreaterThan(0);
      if (key.endsWith("Alpha")) expect(value).toBeLessThanOrEqual(1);
    }
  });
});
