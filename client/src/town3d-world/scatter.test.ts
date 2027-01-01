import { BoxGeometry, Frustum, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, PerspectiveCamera, Vector3 } from "three";
import { expect, test } from "vitest";
import type { Placement } from "../voxel/grid";
import { EYES_LAYER, Scatter, matrixOf } from "./scatter";

// 20×20 に並べた箱を、画面に映る分だけ描く。
const AT: Placement[] = Array.from({ length: 400 }, (_, i) => [(i % 20) * 40, 0, Math.floor(i / 20) * 40, i, 1]);
function boxes() {
  const geometry = new BoxGeometry(10, 10, 10);
  geometry.computeBoundingSphere();
  const shape = Object.assign(new Group().add(new Mesh(geometry, new MeshLambertMaterial())), { faces: 6 });
  const scatter = new Scatter(shape, { min: [0, 0, 0], max: [0, 0, 0], cells: [0, 0, 0], full: new Uint8Array() }, AT, { shadow: false });
  const mesh = scatter.group.children[0] as InstancedMesh, matrix = new Matrix4();
  // 描く物の番号。
  const drawn = () => Array.from({ length: mesh.count }, (_, k) => {
    mesh.getMatrixAt(k, matrix);
    return AT.findIndex(at => matrixOf(at).elements.every((value, e) => Math.abs(value - matrix.elements[e]!) < 1e-3));
  });
  // GPU に送ると決めた範囲を写した先。実際に描かれるのは、こちら。
  const sent = new Float32Array(mesh.instanceMatrix.array.length);
  const send = () => {
    let floats = 0;
    for (const { start, count } of mesh.instanceMatrix.updateRanges) {
      sent.set(mesh.instanceMatrix.array.subarray(start, start + count), start);
      floats += count;
    }
    mesh.instanceMatrix.clearUpdateRanges();
    return floats;
  };
  return { scatter, mesh, drawn, send, sent };
}
function frustumAt(x: number, z: number): Frustum {
  const camera = new PerspectiveCamera(40, 1, 4, 9000);
  camera.position.set(x, 200, z + 200);
  camera.lookAt(new Vector3(x, 0, z));
  camera.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}

test("画面に映る物だけを描き、GPU には、並びが変わった分だけを送る", () => {
  const { scatter, mesh, drawn, send, sent } = boxes();
  const radius = Math.hypot(5, 5, 5);
  for (const [x, z] of [[100, 100], [104, 100], [400, 380], [104, 100], [5000, 5000], [700, 700]] as const) {
    const frustum = frustumAt(x, z);
    scatter.cull(frustum, true);
    const near = AT.flatMap(([px, py, pz], i) => (frustum.planes.every(plane => plane.distanceToPoint(new Vector3(px, py, pz)) >= -radius) ? [i] : []));
    expect(drawn()).toEqual(near);
    expect(mesh.visible).toBe(near.length > 0);
    send();
    expect(sent.subarray(0, near.length * 16)).toEqual(mesh.instanceMatrix.array.subarray(0, near.length * 16));
    // 同じところをもう一度見ても、送らない。
    const { version } = mesh.instanceMatrix;
    scatter.cull(frustumAt(x, z), true);
    expect([send(), mesh.instanceMatrix.version]).toEqual([0, version]);
  }
});

test("カメラが止まっている間に物を半透明にしたら、まとめて描く方から外し、戻したら入れる", () => {
  const { scatter, drawn, send, sent, mesh } = boxes(), frustum = frustumAt(100, 100);
  scatter.cull(frustum, true);
  const all = drawn(), one = all[3]!;
  send();
  scatter.veiled[one]!.fade(0.5);
  scatter.cull(frustum, false);
  expect(drawn()).toEqual(all.filter(i => i !== one));
  send();
  scatter.veiled[one]!.fade(0.3);
  scatter.cull(frustum, false);
  scatter.veiled[one]!.fade(1);
  scatter.cull(frustum, false);
  expect(drawn()).toEqual(all);
  send();
  expect(sent.subarray(0, all.length * 16)).toEqual(mesh.instanceMatrix.array.subarray(0, all.length * 16));
});

test("あとから足した省いた面は、自分の目線の層だけに入り、影を落とさず、同じ物と一緒に並ぶ", () => {
  const { scatter, mesh } = boxes(), frustum = frustumAt(100, 100);
  scatter.cull(frustum, true);
  const geometry = new BoxGeometry(10, 10, 10);
  scatter.fillIn(new Group().add(Object.assign(new Mesh(geometry, new MeshLambertMaterial()), { castShadow: true })));
  // カメラが止まったままでも、次のフレームで並ぶ。
  scatter.cull(frustum, false);
  const added = scatter.group.children.at(-1) as InstancedMesh;
  expect(added.geometry).toBe(geometry);
  expect([added.count, added.visible, added.castShadow, added.layers.mask]).toEqual([mesh.count, true, false, 1 << EYES_LAYER]);
  expect(added.instanceMatrix).toBe(mesh.instanceMatrix);
});
