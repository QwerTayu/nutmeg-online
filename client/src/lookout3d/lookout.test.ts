import { type MemberId, SAY_SHOWN_MS } from "@nutmeg/shared";
import { Color, Fog, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from "three";
import { expect, test } from "vitest";
import type { Builder } from "../town3d-world/builder";
import { TOWER } from "../town3d-world/places";
import { Grid } from "../voxel/grid";
import { packShape } from "../town3d-world/shape";
import { recent } from "./controls";
import { lookout, prepareScenery } from "./lookout";
import { scenery } from "./scenery";
import { Turning, fov, turn } from "./turn";

test("右になぞると左を見る。北をまたぎ、上下は限度で止まる", () => {
  const t = new Turning();
  t.drag(200, 100, 20, 1);
  expect(t.view).toEqual({ yaw: 340, pitch: -20 });
  t.drag(-20, -100, 20, 1);
  expect(t.view).toEqual({ yaw: 0, pitch: 25 });
  expect(turn(t.view, -45, 0).yaw).toBe(315);
  expect(fov(390 / 844)).toBe(60);
  expect(fov(844 / 390)).toBeLessThan(60);
});

test("離してから少し滑って止まる。動きを減らすときはその場で止まる", () => {
  const t = new Turning();
  t.drag(10, 0, 20, 0.2);
  t.slide(16, false);
  expect(t.view.yaw).toBeLessThan(178);
  t.slide(2000, false);
  const stopped = t.view;
  t.slide(16, false);
  expect(t.view).toEqual(stopped);
  t.drag(20, 0, 16, 0.2);
  const held = t.view;
  t.slide(16, true);
  t.slide(16, false);
  expect(t.view).toEqual(held);
});

test("同じ地図の新しいひとこと 3 件だけを町と同じ時間出す", () => {
  const people = ["花", "雪", "空", "風", "灯"].map((name) => ({ name, memberId: name as MemberId }));
  const said = new Map(
    people.map(({ memberId }, at) => [memberId, { t: "said", voice: "mio", at, text: "こんにちは", memberId } as const]),
  );
  expect(recent(people.slice(0, 4), said, 50).map((r) => r.name)).toEqual(["風", "空", "雪"]);
  expect(recent(people, said, SAY_SHOWN_MS + 3)).toHaveLength(1);
  expect(recent(people, said, SAY_SHOWN_MS + 4)).toHaveLength(0);
});

test("目より高い下面だけを残す", () => {
  const g = new Grid(0, 0, 0, 0, 3, 0);
  g.set(0, 0, 0, "cream:2");
  g.set(0, 3, 0, "cream:2");
  expect(packShape(g, {}, 2).faces).toBe(packShape(g).faces + 1);
});

test("遠景が時間切れなら画面で作り、遅れて届いた形で上書きしない", async () => {
  let finish!: (data: ReturnType<typeof scenery>) => void;
  const job = new Promise<ReturnType<typeof scenery>>(resolve => { finish = resolve; });
  const read = prepareScenery((() => job) as Builder);
  expect(read(false)).toBeUndefined();
  const packed = read(true)!;
  expect(packed.rail.index.length).toBeGreaterThan(0);
  finish({ ...packed });
  await job;
  expect(read(false)).toBe(packed);
});

test("遠景と手すりは空を含めて 4 回、14 万三角形以内。降りたら町とカメラを戻す", async () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera(40, 0.5, 4, 3000);
  camera.setViewOffset(390, 844, 0, -20, 390, 844);
  const fog = (scene.fog = new Fog(new Color())),
    background = (scene.background = new Color());
  const world = { tower: new Group(), smokeCloud: new Group() };
  const result = scenery();
  const view = lookout(scene, camera, world, (() => Promise.resolve(result)) as Builder);
  await view.ready;
  expect(camera.position.toArray()).toEqual([TOWER[0], 165, TOWER[1]]);
  expect(camera.getWorldDirection(new Vector3()).z).toBeGreaterThan(0.99);
  expect(world.tower.visible || world.smokeCloud.visible).toBe(false);
  expect(scene.children).toHaveLength(4);
  let triangles = 0,
    disposed = 0;
  for (const m of scene.children) {
    if (!(m instanceof Mesh)) throw Error();
    triangles += m.geometry.index.count / 3;
    m.geometry.addEventListener("dispose", () => disposed++);
    m.material.addEventListener("dispose", () => disposed++);
  }
  expect(triangles).toBeLessThanOrEqual(140000);
  view.dispose();
  expect(disposed).toBe(8);
  expect(scene.children).toHaveLength(0);
  expect(scene.fog).toBe(fog);
  expect(scene.background).toBe(background);
  expect(camera.fov).toBe(40);
  expect(camera.far).toBe(3000);
  expect(camera.view).toMatchObject({ enabled: true, offsetY: -20 });
  expect(world.tower.visible && world.smokeCloud.visible).toBe(true);
  const again = lookout(scene, camera, world, result);
  expect(scene.children).toHaveLength(4);
  again.dispose();
  const quick = lookout(scene, camera, world, (() => Promise.resolve(result)) as Builder);
  quick.dispose();
  await quick.ready;
  expect(scene.children).toHaveLength(0);
});
