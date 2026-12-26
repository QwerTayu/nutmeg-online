import { MOORED_MS, OUTBOUND_MS, OUTDOOR, SAIL_MS, STEP_MS, TOWN, VOYAGE_MS, holds } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { LEAVE_MS, arrivalAt, sailingAt } from "./ship";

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

describe("sailingAt", () => {
  const seen = (elapsed: number, aboard = false) => sailingAt(elapsed, TOWN.berth, OUTDOOR.height, aboard)!;
  // from から to まで、およそ 10 ms おきの、船の y。
  const course = (from: number, to: number, aboard = false) => Array.from({ length: (to - from) / 10 }, (_, i) => seen(from + i * 10, aboard).ship.y);
  const steps = (ys: readonly number[]) => ys.slice(1).map((y, i) => y - ys[i]!);

  test("港に泊まっている船が、沖まで出て、同じところに戻る", () => {
    expect(onBerth(seen(0).ship)).toBe(true);
    expect(steps(course(0, OUTBOUND_MS)).every(dy => dy >= 0)).toBe(true);
    expect(seen(OUTBOUND_MS).ship.y).toBeGreaterThan(OUTDOOR.height);
    expect(steps(course(OUTBOUND_MS, MOORED_MS)).every(dy => dy <= 0)).toBe(true);
    expect(seen(MOORED_MS).ship).toEqual(seen(0).ship);
    expect(seen(VOYAGE_MS - 1).ship).toEqual(seen(0).ship);
    expect(sailingAt(VOYAGE_MS, TOWN.berth, OUTDOOR.height, false)).toBeNull();
    // 船が跳ばない。いちばん速いところでも、1 フレーム（16 ms）に半マスも動かない。
    expect(Math.max(...steps(course(0, VOYAGE_MS)).map(Math.abs))).toBeLessThan(0.2);
  });

  test("沖に着くまではだれも乗せず、戻って泊まってから、船着場に降ろす", () => {
    expect([0, OUTBOUND_MS - 1, OUTBOUND_MS, MOORED_MS].map(elapsed => seen(elapsed).outbound)).toEqual([true, true, false, false]);
    expect([0, OUTBOUND_MS, MOORED_MS, MOORED_MS + STEP_MS / 2].map(elapsed => seen(elapsed).ashore)).toEqual([0, 0, 0, 0.5]);
  });

  test("乗っている人の画面では、沖の外からゆっくり近づき、沖からはほかの画面と同じに戻る", () => {
    const waiting = steps(course(0, OUTBOUND_MS, true)), leaving = steps(course(OUTBOUND_MS, OUTBOUND_MS + 50, true));
    expect(seen(0, true).ship.y).toBeGreaterThan(seen(OUTBOUND_MS, true).ship.y);
    expect(waiting.every(dy => dy < 0)).toBe(true);
    // 沖で止まったり、跳んだりしない。
    expect(leaving[0]! / waiting.at(-1)!).toBeCloseTo(1, 1);
    for (const elapsed of [OUTBOUND_MS, OUTBOUND_MS + SAIL_MS / 2, MOORED_MS + 100]) expect(seen(elapsed, true)).toEqual(seen(elapsed));
  });

  test("時計が合う前で、出た時刻より前に見えても、船は泊まっている", () => {
    expect(seen(-80).ship).toEqual(seen(0).ship);
  });
});
