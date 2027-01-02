import { parseLook, DAYLIGHT, type MemberId, type Motion, OUTDOOR, type Presence, TOWN } from "@nutmeg/shared";
import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from "three";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { TownConnection } from "../connection";
import { worldOf } from "../view3d";
import { dice, lookOf } from "./look";
import { pose } from "./motion";
import { TAP_SHOWN_MS } from "./naming";
import { Crowd } from "./crowd";
import { People } from "./people";
import { build } from "./rig";

// 札の見た目は check:town3d で見る。ここでは DOM なしで、人の姿勢と、札を置く場所だけを見る。
vi.mock("./nameplate", () => ({
  NAMEPLATE_HEIGHT: 32,
  ICON_SIZE: 20,
  nameplateLayer: () => undefined,
  Nameplate: class {
    element = { remove() {} };
    width = 100;
    shown: { order: number; named: boolean } | null = null;
    showName() {}
    showMic() {}
    place(_x: number, _y: number, order: number, named: boolean) { this.shown = { order, named }; }
    hide() { this.shown = null; }
    drawn() { return this.shown; }
  },
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});

const id = "583231" as MemberId;

function peopleWith(motion: Motion): People {
  const presence: Presence = { memberId: id, name: "octocat", map: OUTDOOR.id, motion };
  const town = { members: new Map([[id, presence]]), you: null, layout: TOWN, said: new Map() } as unknown as TownConnection;
  return new People(undefined as unknown as HTMLElement, new EventTarget() as HTMLCanvasElement, new Scene(), town);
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

test("船に乗っている人を船の上に置き、まだ沖にいる人は出さない", () => {
  const you = "2" as MemberId, motion: Motion = { path: [{ x: 20, y: 20 }], startedAt: 0, speed: 4 };
  const members = new Map([id, you].map((memberId) => [memberId, { memberId, name: "octocat", map: OUTDOOR.id, motion } satisfies Presence]));
  const town = { members, you, layout: TOWN, said: new Map() } as unknown as TownConnection;
  const people = new People(undefined as unknown as HTMLElement, new EventTarget() as HTMLCanvasElement, new Scene(), town);
  const camera = new PerspectiveCamera(40, 1, 4, 9000);
  camera.position.set(20.5 * 23, 0, 900);
  camera.updateMatrixWorld();
  const heads = () => ((people.label(camera, { width: 400, height: 400 })), [people.headOf(id)!, people.headOf(you)!] as const);
  people.show(OUTDOOR, 1000, new Map([[you, { feet: new Vector3(20.5 * 23 + 50, 11, 20.5 * 23), heading: undefined }]]));
  const [other, aboard] = heads();
  expect(aboard.x).toBeGreaterThan(other.x + 10);
  expect(aboard.y).toBeLessThan(other.y);
  people.show(OUTDOOR, 1100);
  expect(heads()[1].x).toBeCloseTo(other.x);
  people.show(OUTDOOR, 1200, new Map([[id, null]]));
  expect(heads()[0]).toBeNull();
  expect(people.drawn().map(({ memberId }) => memberId)).toEqual([you]);
});

describe("だれを押したか", () => {
  const you = "1" as MemberId, near = "2" as MemberId, far = "3" as MemberId;
  const size = { width: 390, height: 844 };
  // 南（y が大きい側）から北を見下ろすカメラ。(20, 20) の人が画面の真ん中に映る。
  const camera = new PerspectiveCamera(40, size.width / size.height, 4, 9000);
  const middle = new Vector3(20.5 * 23, 15, 20.5 * 23);
  camera.position.copy(middle).add(new Vector3(0, 320, 450));
  camera.lookAt(middle);
  camera.updateMatrixWorld();

  function townWith(places: ReadonlyMap<MemberId, readonly [number, number]>) {
    const members = new Map([...places].map(([memberId, [x, y]]) => [memberId, { memberId, name: "octocat", map: OUTDOOR.id, motion: { path: [{ x, y }], startedAt: 0, speed: 4 } } as Presence]));
    const town = { members, you, layout: TOWN, said: new Map() } as unknown as TownConnection;
    const canvas = new EventTarget() as HTMLCanvasElement, scene = new Scene();
    const people = new People(undefined as unknown as HTMLElement, canvas, scene, town);
    const frame = (now: number) => {
      people.show(OUTDOOR, now);
      people.label(camera, size);
    };
    // 1 フレームに 1 人ずつ組み立てる。
    for (const _ of places) frame(1000);
    // 3D の点が映っているところの、マウスか指の出来事。
    const event = (type: string, at: Vector3, more: object = {}) => {
      const { x, y } = at.clone().project(camera);
      return Object.assign(new Event(type), { pointerType: "touch", pointerId: 1, offsetX: ((x + 1) / 2) * size.width, offsetY: ((1 - y) / 2) * size.height, ...more }) as unknown as PointerEvent;
    };
    const chest = (memberId: MemberId) => {
      const [x, y] = places.get(memberId)!;
      return new Vector3((x + 0.5) * 23, 16, (y + 0.5) * 23);
    };
    const shown = (memberId: MemberId) => people.drawn().find((person) => person.memberId === memberId)?.plate as { order: number; named: boolean } | null | undefined;
    return { town, people, canvas, scene, members, frame, event, chest, shown };
  }

  test("体を押すとその人を選び、体の横の地面では、だれも選ばない", () => {
    const { people, event, chest } = townWith(new Map([[near, [20, 20]]]));
    expect(people.at(event("pointerdown", chest(near)))).toBe(near);
    expect(people.at(event("pointerdown", new Vector3(21.3 * 23, 0, 20.5 * 23)))).toBeNull();
    // 頭の上のアイコン。
    const { x, y } = people.headOf(near)!;
    expect(people.at(event("pointerdown", middle, { offsetX: x, offsetY: y - 16 }))).toBe(near);
    expect(people.at(event("pointerdown", middle, { offsetX: x + 14, offsetY: y - 16 }))).toBeNull();
  });

  test("重なって見えるときは、手前の人を選ぶ", () => {
    const { people, event } = townWith(new Map([[near, [20, 20]], [far, [20, 19]]]));
    // 手前の人の頭。後ろの人の胸から足が、同じところにある。
    expect(people.at(event("pointerdown", new Vector3(20.5 * 23, 26, 20.5 * 23)))).toBe(near);
    expect(people.at(event("pointerdown", new Vector3(20.5 * 23, 28, 19.5 * 23), { offsetX: people.headOf(far)!.x + 8 }))).toBe(far);
  });

  test("アイコンが重なるときは、ひとことの名前を出して手前に見えている人を選ぶ", () => {
    const { town, people, frame, event, shown } = townWith(new Map([[near, [20, 20]], [far, [20, 19.8]]]));
    const [a, b] = [people.headOf(near)!, people.headOf(far)!], between = event("pointerdown", middle, { offsetX: (a.x + b.x) / 2, offsetY: (a.y + b.y) / 2 - 16 });
    expect(people.at(between)).toBe(near);
    (town.said as Map<MemberId, unknown>).set(far, { memberId: far, text: "こんにちは", at: 1100 });
    frame(1100);
    expect(shown(far)!.order).toBeGreaterThan(shown(near)!.order);
    expect(people.at(between)).toBe(far);
  });

  test("自分を押しても、だれも選ばない。自分の体と札の後ろに隠れた人も選ばない", () => {
    const { people, event, chest } = townWith(new Map([[you, [20, 20]], [far, [20, 18]]]));
    expect(people.at(event("pointerdown", chest(you)))).toBeNull();
    const { x, y } = people.headOf(you)!;
    // 2 マス後ろの人の体は、自分の札の後ろにある。
    const behind = event("pointerdown", chest(far));
    expect(Math.abs(behind.offsetX - x)).toBeLessThan(50);
    expect(Math.abs(behind.offsetY - (y - 16))).toBeLessThan(16);
    expect(people.at(behind)).toBeNull();
  });

  test("建物の後ろに隠れた体は選ばず、透かした建物の向こうの体は選ぶ", () => {
    const { people, scene, event, chest } = townWith(new Map([[near, [20, 20]]]));
    const wall = new Mesh(new BoxGeometry(100, 100, 10), new MeshBasicMaterial());
    wall.position.set(20.5 * 23, 50, 22.5 * 23);
    wall.updateMatrixWorld();
    scene.add(wall);
    expect(people.at(event("pointerdown", chest(near)))).toBeNull();
    wall.material.transparent = true;
    expect(people.at(event("pointerdown", chest(near)))).toBe(near);
  });

  test("掲示板に寄っていて、人を隠している間は、押しても、マウスを重ねても、だれも選ばない", () => {
    const { people, canvas, frame, event, chest, shown } = townWith(new Map([[near, [20, 20]]]));
    people.root.visible = false;
    expect(people.at(event("pointerdown", chest(near)))).toBeNull();
    for (const type of ["pointerdown", "pointerup"]) canvas.dispatchEvent(event(type, chest(near)));
    canvas.dispatchEvent(event("pointermove", chest(near), { pointerType: "mouse" }));
    frame(1100);
    expect(shown(near)?.named).toBe(false);
    // 戻ると、また選べる。隠している間に押した人の名前は、出てこない。
    canvas.dispatchEvent(event("pointerleave", chest(near), { pointerType: "mouse" }));
    people.root.visible = true;
    frame(1200);
    expect(shown(near)?.named).toBe(false);
    expect(people.at(event("pointerdown", chest(near)))).toBe(near);
  });

  test("初めにいた場所から遠くへ歩いた人も選べる", () => {
    const { people, members, frame, event } = townWith(new Map([[near, [20, 20]]]));
    const before = new Vector3(20.5 * 23, 16, 20.5 * 23);
    expect(people.at(event("pointerdown", before))).toBe(near);
    members.set(near, { ...members.get(near)!, motion: { path: [{ x: 23, y: 24 }], startedAt: 0, speed: 4 } });
    frame(2000);
    expect(people.at(event("pointerdown", before))).toBeNull();
    expect(people.at(event("pointerdown", new Vector3(23.5 * 23, 16, 24.5 * 23)))).toBe(near);
  });

  test("マウスを重ねている間だけ名前を出し、いちばん手前に重ねる。人が歩いて離れても戻る", () => {
    const { canvas, members, frame, event, chest, shown } = townWith(new Map([[you, [20, 25]], [near, [20, 20]], [far, [22, 20]]]));
    const mouse = { pointerType: "mouse" };
    expect([you, near, far].map((id) => shown(id)?.named)).toEqual([true, false, false]);
    expect(shown(you)!.order).toBeGreaterThan(shown(near)!.order);
    canvas.dispatchEvent(event("pointermove", chest(near), mouse));
    frame(1100);
    expect([you, near, far].map((id) => shown(id)?.named)).toEqual([true, true, false]);
    expect(shown(near)!.order).toBeGreaterThan(shown(you)!.order);
    canvas.dispatchEvent(event("pointerleave", chest(near), mouse));
    frame(1200);
    expect(shown(near)?.named).toBe(false);
    canvas.dispatchEvent(event("pointermove", chest(near), mouse));
    members.set(near, { ...members.get(near)!, motion: { path: [{ x: 18, y: 20 }], startedAt: 0, speed: 4 } });
    frame(1300);
    expect(shown(near)?.named).toBe(false);
  });

  test("タップしたあとに時計が戻っても、名前は 4 秒で消える", () => {
    const { canvas, frame, event, chest, shown } = townWith(new Map([[near, [20, 20]]]));
    frame(100_000);
    for (const type of ["pointerdown", "pointerup"]) canvas.dispatchEvent(event(type, chest(near)));
    frame(101_000);
    frame(40_000);
    expect(shown(near)?.named).toBe(true);
    frame(40_000 + TAP_SHOWN_MS - 1001);
    expect(shown(near)?.named).toBe(true);
    frame(40_000 + TAP_SHOWN_MS - 1000);
    expect(shown(near)?.named).toBe(false);
  });

  test("マウスを重ねた人は、毎フレームではなく、0.1 秒ごとに調べる", () => {
    const { canvas, scene, frame, event, chest, shown } = townWith(new Map([[near, [20, 20]]]));
    const looks = vi.spyOn(scene, "traverseVisible");
    canvas.dispatchEvent(event("pointermove", chest(near), { pointerType: "mouse" }));
    for (let now = 1100; now < 1200; now += 10) frame(now);
    expect(shown(near)?.named).toBe(true);
    expect(looks).toHaveBeenCalledTimes(1);
    frame(1200);
    expect(looks).toHaveBeenCalledTimes(2);
  });

  test("指でタップすると 4 秒だけ名前を出す。なぞったとき・途中で取り消されたときは出さない", () => {
    const { canvas, frame, event, chest, shown } = townWith(new Map([[near, [20, 20]]]));
    const at = event("pointerdown", chest(near));
    const send = (type: string, dx = 0, more: object = {}) => canvas.dispatchEvent(event(type, middle, { offsetX: at.offsetX + dx, offsetY: at.offsetY, ...more }));
    for (const type of ["pointerup", "pointercancel"]) {
      send("pointerdown");
      send("pointermove", type === "pointerup" ? 40 : 3);
      send("pointermove", 3);
      send(type);
      send("pointerup");
      frame(1500);
      expect(shown(near)?.named).toBe(false);
    }
    send("pointerdown");
    // ほかの指が動いても離れても、変わらない。
    send("pointermove", 60, { pointerId: 2 });
    send("pointerup", 60, { pointerId: 2 });
    send("pointermove", 5);
    frame(2000);
    expect(shown(near)?.named).toBe(false);
    send("pointerup", 5);
    frame(2000 + TAP_SHOWN_MS - 1);
    expect(shown(near)?.named).toBe(true);
    frame(2000 + TAP_SHOWN_MS);
    expect(shown(near)?.named).toBe(false);
  });
});

test("夜の屋外では、住人の色を明るくする。朝・昼・夕は変えない", () => {
  const people = peopleWith({ path: [{ x: 20, y: 20 }], startedAt: 1000, speed: 4 });
  const tone = () => people["crowd"]["material"].color.r;
  const { day, morning, dusk, night } = DAYLIGHT;
  for (const { key, hemi } of [day, morning, dusk]) {
    people.shine(key + hemi);
    expect(tone()).toBe(1);
  }
  people.shine(night.key + night.hemi);
  expect(tone()).toBeCloseTo(1.71, 1);
});

describe("自分の目線", () => {
  const you = "1" as MemberId, near = "2" as MemberId, far = "3" as MemberId;
  const at = (memberId: MemberId, x: number): [MemberId, Presence] => [memberId, { memberId, name: memberId, map: OUTDOOR.id, motion: { path: [{ x, y: 20 }], startedAt: 0, speed: 4 } }];
  function square() {
    const town = { members: new Map([at(you, 20), at(near, 20.2), at(far, 22)]), you, layout: TOWN, said: new Map() } as unknown as TownConnection;
    const people = new People(undefined as unknown as HTMLElement, new EventTarget() as HTMLCanvasElement, new Scene(), town);
    for (let i = 0; i < 3; i++) people.show(OUTDOOR, 1000 + i * 16);
    const drawn = (id: MemberId) => people["crowd"]["parts"].get(people["people"].get(id)!.figure!)!.some(({ instance }) => people["crowd"].mesh.getVisibleAt(instance));
    return { people, drawn };
  }

  test("自分の姿と足元の輪を描かず、上から見ると戻る。ほかの人は、重なるほど近い人の体だけを描かない", () => {
    const { people, drawn } = square(), seen = () => [drawn(you), drawn(near), drawn(far), people["ring"].visible];
    expect(seen()).toEqual([true, true, true, true]);
    people.within = worldOf({ x: 20, y: 20 });
    people.show(OUTDOOR, 1100);
    expect(seen()).toEqual([false, false, true, false]);
    people.within = undefined;
    people.show(OUTDOOR, 1200);
    expect(seen()).toEqual([true, true, true, true]);
  });

  test("自分の名前の札は出さず、ほかの人の札は出す", () => {
    const { people } = square(), camera = new PerspectiveCamera(74, 390 / 844, 2, 9000);
    people.within = worldOf({ x: 20, y: 20 });
    camera.position.copy(people.within).setY(24);
    camera.lookAt(worldOf({ x: 30, y: 20 }, 24));
    camera.updateMatrixWorld();
    people.show(OUTDOOR, 1100);
    people.label(camera, { width: 390, height: 844 });
    expect([people.headOf(you), people.headOf(far)?.onScreen]).toEqual([null, true]);
    expect(people.drawn().map(({ memberId }) => memberId)).toEqual([near, far]);
  });
});

test("着替えの知らせで古い体だけを外し、1 フレームに 1 人ずつ替える", () => {
  const motion = { path: [{ x: 20, y: 20 }], startedAt: 0, speed: 4 } as const;
  const members = new Map([id, "2" as MemberId].map(memberId => [memberId, { memberId, name: "octocat", map: OUTDOOR.id, motion }]));
  const town = Object.assign(Object.create(TownConnection.prototype), { members, you: id, layout: TOWN });
  const people = new People(undefined as unknown as HTMLElement, new EventTarget() as HTMLCanvasElement, new Scene(), town);
  people.show(OUTDOOR, 0);
  people.show(OUTDOOR, 10);
  const remove = vi.spyOn(Crowd.prototype, "remove"), add = vi.spyOn(Crowd.prototype, "add");
  try {
    const look = parseLook("22535387365")!;
    for (const memberId of members.keys()) town.receive({ t: "dressed", memberId, look });
    people.show(OUTDOOR, 20);
    expect(people.drawn().map(p => p.look)).toEqual([look, undefined]);
    people.show(OUTDOOR, 30);
    people.show(OUTDOOR, 40);
    expect(people.drawn().map(p => p.look)).toEqual([look, look]);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[0]![0].parts.some(part => part.joint === "earL")).toBe(true);
  } finally {
    remove.mockRestore();
    add.mockRestore();
  }
});
