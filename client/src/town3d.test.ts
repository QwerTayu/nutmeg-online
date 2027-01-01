import { type MapId, OUTDOOR, type Placed, TOWN, type Tile, type TownMap, clear, distance, mapOf, standingAt, withBuildings } from "@nutmeg/shared";
import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3 } from "three";
import { afterEach, expect, test, vi } from "vitest";
import { Eyes, yawFromDoor } from "./eyes3d/eyes";
import { chair, stool } from "./rooms3d/furniture";
import { type RoomOrder, packRoom, planOf, roomExtras } from "./rooms3d/pack";
import { Room } from "./rooms3d/room";
import { Town3D } from "./town3d";
import { EYES_LAYER } from "./town3d-world/scatter";
import { feetAt } from "./town3d-world/relief";
import { EYE_HEIGHT, VOXELS, tileAtWorld } from "./view3d";

// 自分の目線と、歩く操作・扉の出入りのつなぎ。DOM と WebGL の要る所は、何もしない物に置き換える。

afterEach(() => { vi.unstubAllGlobals(); });

const nothing = () => {};
type Glue = {
  push(step: Tile | undefined): void; switchEyes(): void; enter(map: TownMap, me?: Placed): void;
  readonly eyes: Eyes; readonly parked: boolean; readonly yaw: number;
};
// walked は、地図の上のどの向きへ歩き出したか（undefined は止まった）。
function glue() {
  const layout = withBuildings(TOWN, 4, []), walked: (Tile | undefined)[] = [], eyes = new Eyes(), keys = { sync: vi.fn(), release: vi.fn() };
  const screen = Object.assign(Object.create(Town3D.prototype), {
    eyes, loading: { over: true }, display: { sailing: false }, world: { fillIn: nothing, reveal: nothing, filledIn: true }, horizon: { prepare: () => true }, daylight: {},
    here: mapOf(layout, OUTDOOR.id), camera: new PerspectiveCamera(), feet: new Vector3(), scene: new Scene(),
    calm: { matches: false }, yaw: 0, turns: 0, lastFrame: 0, scenery: nothing, drawGround: nothing, seeFar: nothing, parked: false, keys,
    walkByKey: (step?: Tile) => { walked.push(step); },
  }) as Glue;
  // 目線に切り替え終える。
  const look = () => {
    screen.switchEyes();
    for (let i = 1; i <= 60; i++) eyes.advance(i * 16, 0.016, { ready: true, open: true, calm: false });
  };
  // 扉をくぐって、屋外から id の部屋に着く。
  const inside = (id: string): [TownMap, Placed] => {
    const { to } = mapOf(layout, OUTDOOR.id).doors.find(door => door.to.map === id)!;
    return [mapOf(layout, to.map), { map: to.map as MapId, motion: standingAt(to.tile, 0) }];
  };
  return { screen, eyes, keys, walked, look, inside };
}

test("目線で後ろ向きに扉をくぐり、押したまま上からの見え方に戻しても、向きを変えれば歩く。変えるまでは、また扉へ歩き出さない", () => {
  const { screen, eyes, walked, look, inside } = glue();
  look();
  screen.push({ x: 0, y: 1 });
  screen.enter(...inside("tavern"));
  expect(screen.parked).toBe(true);
  walked.length = 0;
  // 目線の間は、全部離すまで歩かない。
  screen.push({ x: 1, y: 1 });
  expect(walked).toEqual([]);
  screen.switchEyes();
  expect([eyes.on, walked]).toEqual([false, []]);
  screen.push({ x: 1, y: 0 });
  screen.push({ x: 0, y: -1 });
  expect(walked).toEqual([{ x: 1, y: 0 }, { x: 0, y: -1 }]);
});

test("用意を待つ間に見晴らし台へ上がり、用意が終わってから降りると、扉を背にした目線で始まる", () => {
  const { screen, eyes } = glue(), layout = withBuildings(TOWN, 4, []), top = mapOf(layout, "belfry-top" as MapId), { to } = top.doors[0]!;
  screen.switchEyes();
  screen.enter(top);
  expect([eyes.waiting, eyes.on, eyes.share]).toEqual([true, false, 0]);
  Object.assign(screen, { yaw: 2 });
  const belfry = mapOf(layout, to.map), me: Placed = { map: to.map, motion: standingAt(to.tile, 0) };
  screen.enter(belfry, me);
  expect([eyes.waiting, eyes.on, eyes.share]).toEqual([false, true, 1]);
  expect(screen.yaw).toBe(yawFromDoor(belfry, top.id, to.tile));
});

test("前へ歩いて扉をくぐったなら、押したまま上からの見え方に戻しても、そのまま歩く", () => {
  const { screen, walked, look, inside } = glue();
  look();
  screen.push({ x: 0, y: -1 });
  screen.enter(...inside("tavern"));
  walked.length = 0;
  screen.switchEyes();
  expect(walked).toEqual([{ x: 0, y: -1 }]);
});

test("回していた矢印が、上からの見え方で歩く向きに替わったら、その向きに 1 回だけ歩き出す", () => {
  const { screen, keys, walked, look } = glue();
  look();
  // 本物の keys.ts は、切り替えたあとに呼ばれると、押したままの矢印を歩く向きとして伝える。
  keys.sync.mockImplementation(() => screen.push({ x: 1, y: 0 }));
  screen.switchEyes();
  expect(walked).toEqual([{ x: 1, y: 0 }]);
});

// 目線で、map の from に立って、scene の中の点 to を押したときに、歩こうとするマス。歩かなければ undefined。
function presser(map: TownMap, scene: Scene) {
  const camera = new PerspectiveCamera(74, 1, 2, 9000), walked: Tile[] = [];
  camera.layers.enable(EYES_LAYER);
  const screen = Object.assign(Object.create(Town3D.prototype), {
    here: map, scene, camera, caster: new Raycaster(), town: { layout: TOWN }, world: { reliefFrom: () => undefined },
    renderer: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }) } },
    walkTo: (tile: Tile) => { walked.push(tile); },
  }) as unknown as { walkAhead(event: { clientX: number; clientY: number }): void };
  return (from: Tile, to: Vector3): Tile | undefined => {
    camera.position.copy(feetAt(map.id, from)).y += EYE_HEIGHT;
    camera.lookAt(to);
    camera.updateMatrixWorld();
    walked.length = 0;
    screen.walkAhead({ clientX: 200, clientY: 200 });
    return walked[0];
  };
}

test("目線で地面を押すと歩く。手前に壁があれば歩かない。目線だけで描く面も、壁に数える", () => {
  const scene = new Scene(), wall = new Mesh(new BoxGeometry(200, 60, 2), new MeshBasicMaterial()), press = presser(OUTDOOR, scene);
  const from = { x: 28, y: 26 }, to = { x: 28, y: 30 }, ground = feetAt(OUTDOOR.id, to);
  expect(press(from, ground)).toEqual(to);
  wall.position.copy(feetAt(OUTDOOR.id, { x: 28, y: 27 })).y += 30;
  scene.add(wall);
  scene.updateMatrixWorld(true);
  expect(press(from, ground)).toBeUndefined();
  wall.layers.set(EYES_LAYER);
  expect(press(from, ground)).toBeUndefined();
});

test("目線で、部屋の扉の枠の足元を斜めから押しても、隣のマスではなく扉へ歩く", () => {
  const context = { fillRect: nothing, fillText: nothing, measureText: () => ({ width: 200 }) };
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  const map = mapOf(TOWN, "tavern" as MapId), scene = new Scene(), room = new Room(packRoom("tavern")), door = { x: 11, y: 14 };
  expect(map.doors.some(({ tile }) => tile.x === door.x && tile.y === door.y)).toBe(true);
  room.extend(roomExtras("tavern"));
  scene.add(room.group);
  scene.updateMatrixWorld(true);
  const press = presser(map, scene), to = feetAt(map.id, door).add(new Vector3(0, 10, 0.35 * VOXELS));
  expect(press({ x: 9, y: 14 }, to)).toEqual(door);
  room.dispose();
});

test.each([
  ["酒場の椅子と腰掛け", "tavern", 30],
  ["闘技場の、客席の段がマスからはみ出す所", "arena", 20],
] as const)("目線で、歩けるマスの上の低い物を押しても、そのマスへ歩く: %s", (_, id, least) => {
  const context = { fillRect: nothing, fillText: nothing, measureText: () => ({ width: 200 }) };
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  const map = mapOf(TOWN, id as MapId), order: RoomOrder = id, scene = new Scene(), room = new Room(packRoom(order));
  room.extend(roomExtras(order));
  scene.add(room.group);
  scene.updateMatrixWorld(true);
  const press = presser(map, scene), ray = new Raycaster(), eye = new Vector3();
  // from から見て、初めて当たる所。
  const first = (from: Vector3, way: Vector3) => { ray.set(from, way); return ray.intersectObject(scene, true)[0]?.point; };
  const seats = [chair(), stool()].map(({ size }) => size.join());
  const spots = id === "arena"
    ? [[10, 3], [11, 3], [9, 7], [12, 7], [13, 9], [5, 14]].map(([x, y]) => feetAt(map.id, { x: x!, y: y! }))
    : planOf(order).parts.flatMap(({ pieces }) => pieces).filter(({ grid }) => seats.includes(grid.size.join())).flatMap(({ at }) => at.map(([x, , z]) => new Vector3(x, 0, z)));
  let pressed = 0;
  for (const spot of spots) {
    const tile = tileAtWorld(spot.x, spot.z), top = first(spot.clone().setY(spot.y + 20), new Vector3(0, -1, 0))!;
    if (!map.walkable(tile)) continue;
    for (let x = tile.x - 3; x <= tile.x + 3; x++) for (let y = tile.y - 3; y <= tile.y + 3; y++) {
      if (distance(tile, { x, y }) < 1.5 || !clear(map, { x, y })) continue;
      eye.copy(feetAt(map.id, { x, y })).y += EYE_HEIGHT;
      // ほかの物に隠れて見えない所は、押せない。
      if (first(eye, top.clone().sub(eye).normalize())!.distanceTo(top) > 0.5) continue;
      pressed++;
      expect(press({ x, y }, top), `${x},${y} から ${tile.x},${tile.y}`).toEqual(tile);
    }
  }
  expect(pressed).toBeGreaterThan(least);
  room.dispose();
}, 60_000);
