import { OUTDOOR, type Placed, TOWN } from "@nutmeg/shared";
import { Mesh, type MeshLambertMaterial, Scene } from "three";
import { afterEach, expect, test, vi } from "vitest";
import type { TownConnection } from "../connection";
import { LEAVE_MS, SAIL_MS, STEP_MS, arrivalAt } from "../ship";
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

test("船で来た人だけに船を出し、降りるまで歩かせず、去るときに薄くして、消えたら片付ける", () => {
  vi.useFakeTimers({ now: 0 });
  const scene = new Scene(), byShip = [false, true];
  const arrival = new ShipArrival(scene, { takeArrivalByShip: () => byShip.shift() ?? false } as unknown as TownConnection);
  const me: Placed = { map: OUTDOOR.id, motion: { path: [landing], startedAt: 0, speed: 4 } };
  expect(arrival.sail(me, 0)).toBeNull();
  expect([arrival.sailing, scene.children.length]).toEqual([false, 0]);

  const at = (elapsed: number) => {
    vi.setSystemTime(elapsed);
    return arrival.sail(me, elapsed);
  };
  expect(at(0)).not.toBeNull();
  expect([arrival.sailing, scene.children.length]).toEqual([true, 1]);
  const { material } = scene.children[0]!.children.find(part => part instanceof Mesh) as Mesh<never, MeshLambertMaterial>;
  expect(material.opacity).toBe(1);
  expect(at(SAIL_MS + STEP_MS - 1)).not.toBeNull();
  expect(arrival.sailing).toBe(true);
  expect(at(SAIL_MS + STEP_MS + LEAVE_MS / 2)).toBeNull();
  expect([arrival.sailing, material.transparent, material.opacity]).toEqual([false, true, 0.5]);
  expect(at(SAIL_MS + STEP_MS + LEAVE_MS)).toBeNull();
  expect([arrival.sailing, arrival.at, scene.children.length]).toEqual([false, null, 0]);
});
