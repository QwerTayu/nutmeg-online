import { PerspectiveCamera, type Vector3 } from "three";
import { expect, test } from "vitest";
import { ELEVATION, FOV, VOXELS, cameraDistance, cameraOffset, worldOf } from "../view3d";
import { type View, rankFrom, small } from "./order";

// スマホの縦の画面で、広場から北を見る（client/src/town3d.ts の aim と同じ置き方）。
function from(x: number, y: number): View {
  const camera = new PerspectiveCamera(FOV, 390 / 844, 4, 9000), feet = worldOf({ x, y });
  camera.position.copy(feet).add(cameraOffset(0, cameraDistance(844), ELEVATION));
  camera.lookAt(feet);
  camera.updateMatrixWorld();
  return { camera, feet };
}
const at = (x: number, y: number) => small((x + 0.5) * VOXELS, (y + 0.5) * VOXELS);

test("映る物を近い順に、次に場所の決まらない物、そのあとに映らない物を近い順に頼む", () => {
  const rank = rankFrom(from(23, 24)), things = {
    "目の前": [at(23, 23)], "広場の奥": [at(23, 14)], "町の外の丘": [], "すぐ右の、画面の外": [at(31, 24)], "後ろの遠く": [at(23, 47)],
  };
  expect(Object.entries(things).reverse().sort(([, a], [, b]) => rank(a) - rank(b)).map(([name]) => name)).toEqual(Object.keys(things));
});

test("たくさん置く物は、いちばん先になる 1 つで決める", () => {
  const rank = rankFrom(from(23, 24));
  expect(rank([at(2, 2), at(23, 22), at(45, 45)])).toBe(rank([at(23, 22)]));
});

test("足元が映らなくても、上が画面に入る高い建物は、映る物に数える", () => {
  const { camera, feet } = from(23, 24), rank = rankFrom({ camera, feet }), below = { x: feet.x, z: feet.z + 12 * VOXELS, width: VOXELS, depth: VOXELS };
  const ground: Vector3 = worldOf({ x: 23, y: 36 }).project(camera);
  expect(ground.y).toBeLessThan(-1);
  expect(rank([{ ...below, height: 180 }])).toBeLessThan(rank([]));
  expect(rank([{ ...below, height: 1 }])).toBeGreaterThan(rank([]));
});

test("どこから見ているかが分からなければ、順を変えない", () => {
  const rank = rankFrom(undefined);
  expect(new Set([[], [at(1, 1)], [at(40, 40)]].map(rank)).size).toBe(1);
});
