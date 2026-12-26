import { type MemberId, type Motion, OUTDOOR, type Presence, TOWN } from "@nutmeg/shared";
import { PerspectiveCamera, Scene, Vector3 } from "three";
import { beforeEach, expect, test, vi } from "vitest";
import type { TownConnection } from "../connection";
import { dice, lookOf } from "./look";
import { pose } from "./motion";
import { People } from "./people";
import { build } from "./rig";

// 札の見た目は check:town3d で見る。ここでは DOM なしで、人の姿勢と、札を置く場所だけを見る。
vi.mock("./nameplate", () => ({
  NAMEPLATE_HEIGHT: 32,
  nameplateLayer: () => undefined,
  Nameplate: class {
    element = { remove() {} };
    at: [number, number] | null = null;
    showName() {}
    showMic() {}
    place(x: number, y: number) { this.at = [x, y]; }
    hide() { this.at = null; }
    drawn() { return this.at; }
  },
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

const id = "583231" as MemberId;

function peopleWith(motion: Motion): People {
  const presence: Presence = { memberId: id, name: "octocat", map: OUTDOOR.id, motion };
  const town = { members: new Map([[id, presence]]), you: null, layout: TOWN } as unknown as TownConnection;
  return new People(undefined as unknown as HTMLElement, new Scene(), town);
}

test("歩いている人は、初めて描くフレームから、歩く姿勢になる", () => {
  const people = peopleWith({ path: [{ x: 20, y: 20 }, { x: 25, y: 20 }], startedAt: 1000, speed: 4 });
  people.show(OUTDOOR, 1200);
  const walking = build(lookOf(id)).joints;
  pose(walking, "walk", 1.2, dice(id)() * 100);
  expect(Math.abs(walking.legL.rotation.x)).toBeGreaterThan(0.1);
  expect(people.drawn()[0]?.leg).toBeCloseTo(walking.legL.rotation.x);
});

test("町の画面の大きさが 0 のあいだは、札を出さず、頭の位置も返さない", () => {
  const people = peopleWith({ path: [{ x: 20, y: 20 }], startedAt: 1000, speed: 4 });
  people.show(OUTDOOR, 1000);
  const camera = new PerspectiveCamera(40, 390 / 844, 4, 9000);
  camera.position.set(20 * 23, 300, 20 * 23 + 400);
  camera.lookAt(20 * 23, 0, 20 * 23);
  camera.updateMatrixWorld();
  people.label(camera, { width: 390, height: 844 });
  expect(people.headOf(id)?.onScreen).toBe(true);
  people.label(camera, { width: 0, height: 0 });
  expect(people.headOf(id)).toBeNull();
  expect(people.drawn()[0]?.plate).toBeNull();
});

test("船に乗っている自分だけを、船の上に置く", () => {
  const you = "2" as MemberId, motion: Motion = { path: [{ x: 20, y: 20 }], startedAt: 0, speed: 4 };
  const members = new Map([id, you].map((memberId) => [memberId, { memberId, name: "octocat", map: OUTDOOR.id, motion } satisfies Presence]));
  const people = new People(undefined as unknown as HTMLElement, new Scene(), { members, you, layout: TOWN } as unknown as TownConnection);
  const camera = new PerspectiveCamera(40, 1, 4, 9000);
  camera.position.set(20.5 * 23, 0, 900);
  camera.updateMatrixWorld();
  const heads = () => ((people.label(camera, { width: 400, height: 400 })), [people.headOf(id)!, people.headOf(you)!] as const);
  people.show(OUTDOOR, 1000, { feet: new Vector3(20.5 * 23 + 50, 11, 20.5 * 23), heading: undefined });
  const [other, aboard] = heads();
  expect(aboard.x).toBeGreaterThan(other.x + 10);
  expect(aboard.y).toBeLessThan(other.y);
  people.show(OUTDOOR, 1100);
  expect(heads()[1].x).toBeCloseTo(other.x);
});
