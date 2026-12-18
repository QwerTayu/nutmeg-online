import { OUTDOOR, TOWN, holds } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { LEAVE_MS, SAIL_MS, STEP_MS, arrivalAt } from "./ship";

const LANDING = TOWN.spawn.tile;
const at = (elapsed: number) => arrivalAt(elapsed, TOWN.berth, LANDING, OUTDOOR.height);
const onBerth = (point: { x: number; y: number }) => holds(TOWN.berth, { x: Math.round(point.x), y: Math.round(point.y) });

describe("arrivalAt", () => {
  test("starts with you aboard the ship, out at sea below the harbour", () => {
    const { ship, you, landed } = at(0);
    expect(ship?.at.y).toBeGreaterThan(OUTDOOR.height);
    expect(you).toEqual(ship?.at);
    expect(landed).toBe(false);
  });

  test("sails up into the cove, never backing out, and moors on the berth", () => {
    const ys = Array.from({ length: 25 }, (_, i) => at((SAIL_MS * i) / 24).ship?.at.y ?? Number.NaN);
    expect(ys.every((y, i) => i === 0 || y <= (ys[i - 1] ?? y))).toBe(true);
    const moored = at(SAIL_MS).ship?.at;
    expect(moored !== undefined && onBerth(moored)).toBe(true);
  });

  test("keeps you aboard while sailing, and steps you onto the pier once moored", () => {
    const halfway = at(SAIL_MS / 2);
    expect(halfway.you).toEqual(halfway.ship?.at);
    const stepping = at(SAIL_MS + STEP_MS / 2);
    expect(stepping.ship?.at).toEqual(at(SAIL_MS).ship?.at);
    expect(stepping.you?.x).toBeGreaterThan(at(SAIL_MS).ship?.at.x ?? Number.POSITIVE_INFINITY);
    expect(stepping.you?.x).toBeLessThan(LANDING.x);
    expect(stepping.landed).toBe(false);
  });

  test("lets you walk once you are on the pier, while the ship sails off and fades", () => {
    const leaving = at(SAIL_MS + STEP_MS + LEAVE_MS / 2);
    expect(leaving.landed).toBe(true);
    expect(leaving.you).toBeNull();
    expect(leaving.ship?.alpha).toBeGreaterThan(0);
    expect(leaving.ship?.alpha).toBeLessThan(1);
    expect(at(SAIL_MS + STEP_MS + LEAVE_MS)).toEqual({ ship: null, you: null, landed: true });
  });
});
