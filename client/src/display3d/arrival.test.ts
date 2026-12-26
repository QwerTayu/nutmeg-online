import { OUTDOOR, type Placed, TOWN } from "@nutmeg/shared";
import { Scene } from "three";
import { afterEach, expect, test, vi } from "vitest";
import type { TownConnection } from "../connection";
import { SAIL_MS, STEP_MS, arrivalAt } from "../ship";
import { VOXELS, worldOf } from "../view3d";
import { ShipArrival, aboardAt } from "./arrival";

afterEach(() => { vi.useRealTimers(); });

const landing = { x: 12, y: 36 };
const feetAt = (elapsed: number) => aboardAt(elapsed, arrivalAt(elapsed, TOWN.berth, landing, OUTDOOR.height).you!, landing);

test("船の上では甲板に立ち、船と一緒に進む", () => {
  const start = feetAt(0), moored = feetAt(SAIL_MS - 1);
  expect(start.heading).toBeUndefined();
  expect(start.feet.y).toBe(moored.feet.y);
  expect(start.feet.y).toBeGreaterThan(0);
  expect(start.feet.z).toBeGreaterThan(OUTDOOR.height * VOXELS);
  expect(moored.feet.x).toBeCloseTo(start.feet.x);
});

test("船着場へは東を向いて降り、降りるマスの地面にちょうど着く", () => {
  // 動きが飛ばないよう、甲板から降り始めるところも、降り終えるところも続いている。
  expect(feetAt(SAIL_MS + 1).feet.distanceTo(feetAt(SAIL_MS - 1).feet)).toBeLessThan(2);
  expect(Math.sin(feetAt(SAIL_MS + 100).heading!)).toBeGreaterThan(0.9);
  expect(feetAt(SAIL_MS + STEP_MS - 1).feet.distanceTo(worldOf(landing))).toBeLessThan(1);
});

test("船で来た人だけに船を出し、降りるまで歩かせず、降りたら、泊まっている船と入れ替える", () => {
  vi.useFakeTimers({ now: 0 });
  const scene = new Scene(), byShip = [false, true], moored: boolean[] = [];
  const arrival = new ShipArrival(scene, { takeArrivalByShip: () => byShip.shift() ?? false } as unknown as TownConnection, now => moored.push(now));
  const me: Placed = { map: OUTDOOR.id, motion: { path: [landing], startedAt: 0, speed: 4 } };
  expect(arrival.sail(me, 0)).toBeNull();
  expect([arrival.sailing, scene.children.length, moored]).toEqual([false, 0, []]);

  const at = (elapsed: number) => {
    vi.setSystemTime(elapsed);
    return arrival.sail(me, elapsed);
  };
  expect(at(0)).not.toBeNull();
  expect([arrival.sailing, scene.children.length, moored]).toEqual([true, 1, [false]]);
  expect(at(SAIL_MS + STEP_MS - 1)).not.toBeNull();
  expect(arrival.sailing).toBe(true);
  expect(at(SAIL_MS + STEP_MS)).toBeNull();
  expect([arrival.sailing, arrival.at, scene.children.length, moored]).toEqual([false, null, 0, [false, true]]);
});
