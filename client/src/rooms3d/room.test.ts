import { OUTDOOR, TOWN, type TownMap, type Workshop, mapOf, withWorkshops, workshopId } from "@nutmeg/shared";
import { type BufferGeometry, Group, type Material, Mesh, MeshLambertMaterial, Scene, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cameraOffset } from "../view3d";
import { accentOf } from "./accent";
import { Rooms, lookOf } from "./room";
import type { Screen } from "./rooms";

describe("lookOf", () => {
  const me = new Vector3(100, 0, 100), from = (turns: number) => cameraOffset((turns * Math.PI) / 4, 500).add(me);
  const north: Screen = { from: [0, 40], to: [200, 40], height: 62, inward: [0, 1] };
  test("奥の壁は、南から見ると出し、北から見ると消す", () => {
    expect([0, 1, 7].map(k => lookOf(north, from(k), me))).toEqual(["shown", "shown", "shown"]);
    expect([3, 4, 5].map(k => lookOf(north, from(k), me))).toEqual(["hidden", "hidden", "hidden"]);
  });
  test("真横から見た壁は出す", () => expect([2, 6].map(k => lookOf(north, from(k), me))).toEqual(["shown", "shown"]));

  // 自分のすぐ東の仕切り。
  const divider = (gap: number, height: number): Screen => ({ from: [100 + gap, 80], to: [100 + gap, 120], height });
  test("仕切りは、カメラと自分の間にあるときだけ透かす", () => {
    expect(lookOf(divider(15, 29), from(6), me)).toBe("faded"); // 東から見る
    expect(lookOf(divider(15, 29), from(2), me)).toBe("shown"); // 西から見る
    expect(lookOf(divider(15, 29), from(0), me)).toBe("shown"); // 南から見る
  });
  test("足元まで見えるほど低いか遠い仕切りは、透かさない", () => {
    expect(lookOf(divider(15, 10), from(6), me)).toBe("shown");
    expect(lookOf(divider(60, 29), from(6), me)).toBe("shown");
  });
  test("端のすぐ横に、体の縁だけが隠れるときも透かす", () => {
    const past = (z: number): Screen => ({ from: [115, z], to: [115, z + 40], height: 29 });
    expect(lookOf(past(106), from(6), me)).toBe("faded");
    expect(lookOf(past(114), from(6), me)).toBe("shown");
  });
});

test("ギルドの色は、見た目の近い素材になる", () => {
  expect(["#c65e45", "#5479be", "#2f8f83", "#427545", "#8d7bd4", "#f2c14e"].map(accentOf)).toEqual(["red", "sea", "bronze", "green", "plum", "gold"]);
});

describe("Rooms", () => {
  beforeEach(() => {
    const context = { fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 200 }) };
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  const shop = (stage: number, more: Partial<Workshop> = {}): Workshop => ({ plot: 4, name: "見本", kind: "PJ", stage, members: 5, color: "#c25547", built: 0, progress: 0, ...more });
  const inside = (s: Workshop): TownMap => mapOf(withWorkshops(TOWN, [s]), workshopId(4));
  const shown = (scene: Scene): Group => (scene.children[0] instanceof Group ? scene.children[0] : expect.fail("部屋が出ていない"));
  // 今出している部屋の、GPU に載る物（形・材質・絵）。片付けたら gone に入る。
  function track(room: Group): { all: Set<unknown>; gone: Set<unknown> } {
    const all = new Set<unknown>(), gone = new Set<unknown>();
    const watch = (o: { addEventListener: (type: "dispose", listener: () => void) => void }) => {
      if (all.has(o)) return;
      all.add(o);
      o.addEventListener("dispose", () => gone.add(o));
    };
    room.traverse(o => {
      if (!(o instanceof Mesh)) return;
      const material = o.material as Material;
      watch(o.geometry as BufferGeometry);
      watch(material);
      if (material instanceof MeshLambertMaterial && material.map !== null) watch(material.map);
    });
    return { all, gone };
  }

  test("部屋を出ると、形・材質・看板の絵を全部片付ける。透かした材質も残さない", () => {
    const scene = new Scene(), rooms = new Rooms(scene);
    rooms.show(inside(shop(2)), [shop(2)]);
    const plain = track(shown(scene));
    // 作業場の右の仕切りのすぐ左に立ち、東から見て、仕切りを透かす。
    const me = new Vector3(5.5 * 23, 6, 4.5 * 23);
    const eye = cameraOffset((6 * Math.PI) / 4, 556).add(me);
    shown(scene).updateMatrixWorld(true);
    const before = rooms.drawn(eye, me)!;
    rooms.look(eye, me);
    const after = rooms.drawn(eye, me)!;
    // 透かす前は仕切りと右の壁に隠れていて、透かすと見える。
    expect(before.seen).toBeLessThanOrEqual(0.5);
    expect(after.looks).toContain("faded");
    expect(after.seen).toBe(1);
    const faded = track(shown(scene));
    expect([...faded.all].some(o => !plain.all.has(o))).toBe(true);
    expect(rooms.show(OUTDOOR, [shop(2)])).toBe(false);
    expect(scene.children).toEqual([]);
    expect(plain.gone).toEqual(plain.all);
    expect(faded.gone).toEqual(faded.all);
    expect(rooms.drawn(eye, me)).toBeNull();
  });

  test("中にいる間に工房の段が上がると作り直し、形が変わらない知らせでは作り直さない", () => {
    const scene = new Scene(), rooms = new Rooms(scene);
    rooms.show(inside(shop(1)), [shop(1)]);
    const first = shown(scene), before = track(first);
    rooms.show(inside(shop(1, { progress: 5 })), [shop(1, { progress: 5, built: 5 })]);
    expect(shown(scene)).toBe(first);
    expect(before.gone.size).toBe(0);
    rooms.show(inside(shop(2)), [shop(2)]);
    expect(scene.children.length).toBe(1);
    expect(shown(scene)).not.toBe(first);
    expect(before.gone).toEqual(before.all);
  });
});
