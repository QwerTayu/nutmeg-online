import { type MapId, OUTDOOR, type Placed, TOWN, type Tile, type TownMap, mapOf, standingAt, withBuildings } from "@nutmeg/shared";
import { PerspectiveCamera, Scene, Vector3 } from "three";
import { expect, test, vi } from "vitest";
import { Eyes } from "./eyes3d/eyes";
import { Town3D } from "./town3d";

// 自分の目線と、歩く操作・扉の出入りのつなぎ。DOM と WebGL の要る所は、何もしない物に置き換える。

const nothing = () => {};
type Glue = {
  push(step: Tile | undefined): void; switchEyes(): void; enter(map: TownMap, me?: Placed): void;
  readonly eyes: Eyes; readonly parked: boolean; readonly yaw: number;
};
// walked は、地図の上のどの向きへ歩き出したか（undefined は止まった）。
function glue() {
  const layout = withBuildings(TOWN, 4, []), walked: (Tile | undefined)[] = [], eyes = new Eyes(), keys = { sync: vi.fn(), release: vi.fn() };
  const screen = Object.assign(Object.create(Town3D.prototype), {
    eyes, loading: { over: true }, display: { sailing: false }, world: { fillIn: nothing, reveal: nothing },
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
