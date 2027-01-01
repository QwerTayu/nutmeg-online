import type { Workshop } from "@nutmeg/shared";
import { type BufferGeometry, type Material, Raycaster, Mesh, type MeshBasicMaterial, MeshLambertMaterial, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Light, NOON, daylight } from "../daylight";
import { EYE_HEIGHT, cameraOffset } from "../view3d";
import { accentOf } from "./accent";
import { type PackedPart, packRoom, roomExtras } from "./pack";
import { Room, lookOf } from "./room";
import type { Screen } from "./rooms";

// 変更前の本体の描画数と三角形（硝子・看板も含む）。追加分は下面だけで、柱間の継ぎ目も含まない。
test.each([
  ["library", 14, 93230, 6514],
  ["market", 22, 60798, 6148],
  ["belfry", 12, 43094, 4196],
  ["arena", 31, 226338, 33352],
] as const)("%s の本体の形を保ち、自分の目線にだけ下面を足す", (order, calls, triangles, below) => {
  const count = (parts: readonly PackedPart[]) => parts.reduce((n, p) =>
    n + 2 * (p.glass.length + Number(!!p.sign)) + p.skins.reduce((sum, s) => sum + s.index.length / 3, 0), 0);
  const { parts } = packRoom(order), extras = roomExtras(order).filter(p => !p.ceiling);
  expect(parts.reduce((n, p) => n + p.skins.length + Number(!!p.glass.length) + Number(!!p.sign), 0)).toBe(calls);
  expect(count(parts)).toBe(triangles);
  expect(count(extras)).toBe(below);
  for (const part of extras) {
    expect(parts.map(p => p.at)).toContainEqual(part.at);
    for (const skin of part.skins) {
      expect(skin.normal.every((v, k) => k % 4 !== 1 || v === -127)).toBe(true);
      expect(skin.position.every((v, k) => k % 3 !== 1 || v > 0)).toBe(true);
    }
  }
}, 60000);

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

describe("Room", () => {
  beforeEach(() => {
    const context = { fillRect: () => {}, fillText: () => {}, measureText: () => ({ width: 200 }) };
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  test("天井とランタンは影を落とさず、上から見たときの形と点の光は変わらない", () => {
    const shop = (kind: Workshop["kind"], members: number): Workshop => ({
      plot: 4, name: "見本", kind, stage: 1, members, color: "#c25547", built: 0, progress: 0,
    });
    for (const [order, calls, triangles, additions] of [
      ["office", 11, 17934, 3], ["tavern", 15, 88670, 2], [shop("PJ", 12), 16, 37584, 2], [shop("TM", 7), 16, 23956, 3],
    ] as const) {
      const room = new Room(packRoom(order)), eye = new Vector3(0, 500, 400), me = new Vector3();
      const visible = () => {
        const meshes: Mesh[] = [];
        room.group.traverseVisible(o => { if (o instanceof Mesh) meshes.push(o); });
        return meshes;
      };
      const base = visible(), light = room.painted();
      expect(base.length).toBe(calls);
      expect(base.reduce((sum, m) => sum + m.geometry.index!.count / 3, 0)).toBe(triangles);
      room.look(eye, me);
      const above = visible();
      const extras = roomExtras(order);
      room.extend(extras);
      room.look(eye, me, true);
      const added = visible().filter(m => !base.includes(m));
      expect(added.length).toBe(additions);
      // 海図・工具掛けの底はほかの家具と同じく影を落とす。梁とランタンは落とさない。
      expect(extras.filter(p => p.ceiling).flatMap(p => p.skins)).toHaveLength(2);
      expect(added.map(m => m.castShadow)).toEqual(extras.flatMap(p => p.skins.map(s => !p.ceiling && s.kind === "solid")));
      expect(room.painted()).toEqual(light);
      room.look(eye, me);
      expect(visible().map(m => m.id)).toEqual(above.map(m => m.id));
      const kept = track(room);
      room.dispose();
      expect(kept.gone).toEqual(kept.all);
    }
  }, 60000);

  // 部屋の、GPU に載る物（形・材質・絵）。片付けたら gone に入る。
  function track(room: Room): { all: Set<unknown>; gone: Set<unknown> } {
    const all = new Set<unknown>(), gone = new Set<unknown>();
    const watch = (o: { addEventListener: (type: "dispose", listener: () => void) => void }) => {
      if (all.has(o)) return;
      all.add(o);
      o.addEventListener("dispose", () => gone.add(o));
    };
    room.group.traverse(o => {
      if (!(o instanceof Mesh)) return;
      const material = o.material as Material;
      watch(o.geometry as BufferGeometry);
      watch(material);
      if (material instanceof MeshLambertMaterial && material.map !== null) watch(material.map);
    });
    return { all, gone };
  }

  test("段の上に立つ人の見えている割合は、その段の高さから測る", () => {
    // 闘技場の西の客席の 4 段目（高さ 32）に立ち、舞台の側から見る。
    const room = new Room(packRoom("arena")), me = new Vector3(2.5 * 23, 32 + 6, 10.5 * 23), eye = cameraOffset((6 * Math.PI) / 4, 556).add(me);
    room.group.updateMatrixWorld(true);
    room.look(eye, me);
    expect(room.seen(eye, me)).toBe(1);
    room.dispose();
  });

  test("自分の目線では、壁を消さず、何も透かさない。上から見ると、また消して透かす", () => {
    const room = new Room(packRoom("tavern")), me = new Vector3(8.5 * 23, 6, 8.5 * 23), eye = cameraOffset(0, 556).add(me);
    room.look(eye, me);
    const above = room.looks();
    expect(above).toContain("hidden");
    room.look(me.clone().setY(EYE_HEIGHT), me, true);
    expect(new Set(room.looks())).toEqual(new Set(["shown"]));
    room.group.traverse(o => { expect(o.visible && !(o instanceof Mesh && (o.material as Material).transparent)).toBe(true); });
    room.look(eye, me);
    expect(room.looks()).toEqual(above);
    room.dispose();
  });

  test("自分の目線に移る途中で、カメラがまだ手前の壁の外にある間は、その壁だけを出さない", () => {
    const room = new Room(packRoom("tavern")), me = new Vector3(8.5 * 23, 6, 14.5 * 23), eye = me.clone().setY(30);
    room.look(eye.clone().setZ(15 * 23 + 12), me, true);
    expect(room.looks().filter(look => look !== "shown")).toEqual(["hidden"]);
    room.look(eye, me, true);
    expect(new Set(room.looks())).toEqual(new Set(["shown"]));
    // 戸口に立って、壁の線の外に出ても、消さない。
    const door = me.clone().setZ(15 * 23 + 3);
    room.look(door.clone().setY(30), door, true);
    expect(new Set(room.looks())).toEqual(new Set(["shown"]));
    room.dispose();
  });

  test("片付けると、形・材質・看板の絵を全部捨てる。透かした材質も残さない", () => {
    const shop: Workshop = { plot: 4, name: "見本", kind: "PJ", stage: 2, members: 5, color: "#c25547", built: 0, progress: 0 };
    const room = new Room(packRoom(shop)), plain = track(room);
    // 作業場の右の仕切りのすぐ左に立ち、東から見て、仕切りを透かす。
    const me = new Vector3(5.5 * 23, 6, 4.5 * 23);
    const eye = cameraOffset((6 * Math.PI) / 4, 556).add(me);
    room.group.updateMatrixWorld(true);
    const before = room.seen(eye, me);
    room.look(eye, me);
    // 透かす前は仕切りと右の壁に隠れていて、透かすと見える。
    expect(before).toBeLessThanOrEqual(0.5);
    expect(room.looks()).toContain("faded");
    expect(room.seen(eye, me)).toBe(1);
    const faded = track(room);
    expect([...faded.all].some(o => !plain.all.has(o))).toBe(true);
    room.dispose();
    expect(plain.gone).toEqual(plain.all);
    expect(faded.gone).toEqual(faded.all);
  });
});

test("中にいる間に日が暮れると、窓の外・窓の灯り・点の光が替わる。透かした壁の窓も一緒に替わる", () => {
  const night = daylight(Date.parse("2026-12-22T00:00+09:00"));
  // 硝子の窓があるのは酒場、光るボクセルの窓があるのは闘技場。
  const tavern = new Room(packRoom("tavern")), arena = new Room(packRoom("arena"));
  const coat = (room: Room, plain: Material) => Object.values(room["coats"].get(plain)!);
  const look = () => [
    coat(tavern, tavern["glass"]).map(glass => (glass as MeshBasicMaterial).color.getHexString()),
    coat(arena, arena["voxels"].pane).map(pane => (pane as MeshLambertMaterial).emissiveIntensity),
    tavern["glows"].map(({ light }) => light.intensity),
  ];
  const sky = (light: Light) => light.mid.getHexString();
  // 酒場の点の光の 1 つ目は、昼も燃えている暖炉。
  expect(look()).toEqual([[sky(NOON), sky(NOON)], [0, 0], [1.3 * 30, 12, 0.9 * 12, 0.9 * 12]]);
  for (const room of [tavern, arena]) room.shine(night);
  expect(look()).toEqual([[sky(night), sky(night)], [night.pane, night.pane], [1.3 * 120, 162, 0.9 * 162, 0.9 * 162]]);
  for (const room of [tavern, arena]) room.dispose();
});

test("闘技場の胸壁の歯を横から見ても、側面が残る", () => {
  const room = new Room(packRoom("arena"));
  room.group.updateMatrixWorld();
  const turn = -Math.PI + Math.PI / 32, axis = new Vector3(0, 1, 0);
  const from = new Vector3(17, 100.5, 215.5).applyAxisAngle(axis, turn).add(new Vector3(241.5, 0, 241.5));
  const ray = new Raycaster(from, new Vector3(1, 0, 0).applyAxisAngle(axis, turn));
  expect(ray.intersectObject(room.group)[0]?.distance).toBeCloseTo(3);
  room.dispose();
});

test("闘技場で使う窓の灯りも、使わない硝子も 1 回ずつ片付ける", () => {
  const room = new Room(packRoom("arena"));
  const materials = [...Object.values(room["voxels"]), room["glass"]];
  const calls = materials.map(material => vi.spyOn(material, "dispose"));
  room.dispose();
  expect(calls.map(call => call.mock.calls.length)).toEqual([1, 1, 1, 1]);
});

test("部屋の法線と色を整数で送り、描くときに正規化する", () => {
  const packed = packRoom("office"), room = new Room(packed);
  for (const { skins } of packed.parts) for (const skin of skins) {
    expect(skin.normal).toBeInstanceOf(Int8Array);
    expect(skin.color).toBeInstanceOf(Uint16Array);
    // 色の 4 つ目は不透明度。0 だと、透かした物が消える。
    expect(new Set(skin.color.filter((_, i) => i % 4 === 3))).toEqual(new Set([65535]));
  }
  room.group.traverse(o => {
    if (!(o instanceof Mesh) || !o.geometry.hasAttribute("color")) return;
    for (const name of ["normal", "color"]) expect(o.geometry.getAttribute(name).normalized).toBe(true);
    // 頂点は、どれも 4 バイトの境目にそろえる。
    for (const { array, itemSize } of Object.values((o.geometry as BufferGeometry).attributes)) expect((array as Float32Array).BYTES_PER_ELEMENT * itemSize % 4).toBe(0);
  });
  room.dispose();
});
