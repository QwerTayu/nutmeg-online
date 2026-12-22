import { describe, expect, test } from "vitest";
import { COLOR_ROLES, PALETTE, colorNumber, roleHex, roleNumber } from "./design-tokens";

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
