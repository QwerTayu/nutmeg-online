import { PerspectiveCamera, Raycaster, Scene, Vector3, type WebGLRenderer } from "three";
import { expect, test, vi } from "vitest";
import { NOON, daylight, hazeOf } from "../daylight";
import { scenery } from "../lookout3d/scenery";
import { Horizon } from "./horizon";

test("空と遠景は初めに 1 回だけ作り、あとは出し入れだけをする。遠い霧は、見せている間だけ返す", () => {
  const scene = new Scene(), compile = vi.fn(), horizon = new Horizon(scene, { compile } as unknown as WebGLRenderer, new PerspectiveCamera());
  const eye = new Vector3(10, 24, 30), [root] = scene.children, packed = scenery();
  expect(horizon.show(true, eye)).toBeUndefined();
  // 山と雲が届く前は、空だけで見せられる。
  expect(horizon.prepare(undefined, NOON)).toBe(false);
  expect(horizon.show(true, eye)).toMatchObject({ near: 800, far: 5600 });
  expect(root!.children).toHaveLength(1);
  expect(root!.children[0]!.position).toEqual(eye);
  expect(horizon.prepare(packed, NOON)).toBe(true);
  const parts = [...root!.children];
  expect(parts).toHaveLength(3);
  expect(horizon.show(true, eye, true)).toBeUndefined();
  expect(root!.visible).toBe(true);
  expect(parts.map(p => p.visible)).toEqual([true, false, false]);
  for (let i = 0; i < 5; i++) {
    expect(horizon.show(false, eye)).toBeUndefined();
    expect(root!.visible).toBe(false);
    expect(horizon.prepare(packed, NOON)).toBe(true);
    horizon.show(true, eye);
  }
  expect(root!.children).toEqual(parts);
  expect(parts.every(p => p.visible)).toBe(true);
  expect(compile).toHaveBeenCalledOnce();
  const night = daylight(new Date("2026-06-21T13:00:00Z").getTime());
  horizon.shine(night);
  expect(horizon.show(true, eye)!.color.getHexString()).toBe(hazeOf(night).getHexString());
});

test("空と遠景は、押した所を探す光線に当たらない", () => {
  const scene = new Scene(), horizon = new Horizon(scene, { compile() {} } as unknown as WebGLRenderer, new PerspectiveCamera()), eye = new Vector3(500, 24, 500);
  horizon.prepare(scenery(), NOON);
  horizon.show(true, eye);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  for (const [x, y, z] of [[0, 1, 0], [1, 0.1, 0], [0, 0.02, -1], [-1, -0.1, 0.3]] as const) {
    ray.set(eye, new Vector3(x, y, z).normalize());
    expect(ray.intersectObject(scene, true)).toEqual([]);
  }
});
