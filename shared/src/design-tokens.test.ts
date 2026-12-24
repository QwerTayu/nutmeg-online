import { describe, expect, test } from "vitest";
import { COLOR_ROLES, HAIR_RAMPS, MATERIAL_RAMPS, PALETTE, SKIN_RAMPS, colorNumber, roleHex, roleNumber } from "./design-tokens";
import type { ColorRole } from "./design-tokens";

/** WCAG の相対輝度。 */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: ColorRole, b: ColorRole): number {
  const [x, y] = [luminance(roleHex(a)), luminance(roleHex(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("PALETTE", () => {
  // DIRECTION.md: 純黒・純白は使わない。
  test("has only #rrggbb colors, without pure black or pure white", () => {
    for (const hex of Object.values(PALETTE)) expect(hex).toMatch(/^#(?!000000|ffffff)[0-9a-f]{6}$/);
  });
});

describe("COLOR_ROLES", () => {
  test("every role points at a palette color", () => {
    for (const color of Object.values(COLOR_ROLES)) expect(PALETTE).toHaveProperty(color);
  });

  // DIRECTION.md: 文字は 4.5 以上、目印は 3 以上。
  test.each<[ColorRole, ColorRole]>([
    ["text", "surface-panel"],
    ["text", "surface-well"],
    ["text", "surface-raised"],
    ["text-muted", "surface-panel"],
    ["text-muted", "surface-well"],
    ["text-muted", "surface-raised"],
    ["danger-text", "surface-panel"],
    ["danger-text", "surface-well"],
    ["text-on-accent", "accent"],
    ["bubble-text", "bubble-bg"],
    ["nameplate-text", "nameplate-bg"],
    ["board-text", "board-bg"],
  ])("%s is readable on %s", (text, surface) => {
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  test.each<[ColorRole, ColorRole]>([
    ["accent", "surface-panel"],
    ["accent", "surface-well"],
    ["focus", "surface-panel"],
    ["positive", "surface-panel"],
    ["danger", "surface-panel"],
    ["board-mark", "board-bg"],
  ])("%s stands out on %s", (mark, surface) => {
    expect(contrast(mark, surface)).toBeGreaterThanOrEqual(3);
  });
});

describe("ramps", () => {
  test.each(Object.entries({ ...MATERIAL_RAMPS, ...prefix("skin", SKIN_RAMPS), ...prefix("hair", HAIR_RAMPS) }))("%s gets lighter step by step", (_, ramp) => {
    const steps = ramp.map(luminance);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });
});

function prefix<T>(head: string, table: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(table).map(([name, value]) => [`${head}-${name}`, value]));
}

describe("colors", () => {
  test("colorNumber turns #rrggbb into 0xRRGGBB", () => {
    expect(colorNumber("ink-deep")).toBe(0x1e1c2a);
    expect(roleNumber("surface-panel")).toBe(0x2e2c3f);
    expect(roleHex("accent")).toBe(PALETTE["accent-gold"]);
  });
});
