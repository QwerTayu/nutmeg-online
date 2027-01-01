import { BoxGeometry, Frustum, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, PerspectiveCamera, Vector3 } from "three";
import { expect, test } from "vitest";
import type { Placement } from "../voxel/grid";
import { Scatter, matrixOf } from "./scatter";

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

test("同じ木を境界で行き来しても、近い形と遠い形が交互に出ない", () => {
  const { scatter } = boxes(), frustum = frustumAt(0, 0);
  const shape = () => new Group().add(new Mesh(new BoxGeometry(10, 10, 10)));
  scatter.fillIn(shape(), shape(), 2);
  const [near, far] = scatter.group.children.slice(-2) as [InstancedMesh, InstancedMesh];
  const matrix = new Matrix4(), center = new Vector3();
  // 原点の箱が、どちらの並びに何度入っているか。球の表面までの距離で測る。
  const count = (mesh: InstancedMesh) => {
    let n = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      if (center.setFromMatrixPosition(matrix).lengthSq() === 0) n++;
    }
    return n;
  };
  const at = (distance: number, sharp = 250, moved = true) => {
    scatter.cull(frustum, moved, { eye: new Vector3(0, 0, distance + Math.hypot(5, 5, 5)), sharp });
    return [count(near), count(far)];
  };
  expect(at(249)).toEqual([1, 0]);
  for (const distance of [251, 249, 251, 231]) expect(at(distance)).toEqual([0, 1]);
  expect(at(229)).toEqual([1, 0]);
  expect(at(249)).toEqual([1, 0]);
  expect(at(249, 200, false)).toEqual([0, 1]);
  scatter.cull(frustum, false);
  expect(at(249, 250, false)).toEqual([1, 0]);
});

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

test("自分の目線では、近くの物は全部の面のある形で、遠くの物は 2 倍にした粗い形で、1 回ずつ描く。上から見ると、元の形に戻る", () => {
  const { scatter, mesh, drawn } = boxes(), frustum = frustumAt(100, 100), eye = new Vector3(100, 200, 300);
  scatter.cull(frustum, true);
  const all = drawn(), shape = () => new Group().add(Object.assign(new Mesh(new BoxGeometry(10, 10, 10), new MeshLambertMaterial()), { castShadow: true }));
  // 自分の目線の形が届く前は、元の形で描く。
  scatter.cull(frustum, true, { eye, sharp: 250 });
  expect(drawn()).toEqual(all);
  scatter.fillIn(shape(), shape(), 2);
  // カメラが止まったままでも、次のフレームで替わる。
  scatter.cull(frustum, false, { eye, sharp: 250 });
  const [near, far] = scatter.group.children.slice(-2) as [InstancedMesh, InstancedMesh], matrix = new Matrix4(), at = new Vector3();
  const places = (from: InstancedMesh) => Array.from({ length: from.count }, (_, k) => {
    from.getMatrixAt(k, matrix);
    return { away: at.setFromMatrixPosition(matrix).distanceTo(eye), size: matrix.getMaxScaleOnAxis() };
  });
  expect([mesh.visible, near.visible, far.visible, near.castShadow, far.castShadow]).toEqual([false, true, true, false, false]);
  expect(near.count + far.count).toBe(all.length);
  const radius = Math.hypot(5, 5, 5);
  for (const { away, size } of places(near)) expect(away - radius <= 250 && Math.abs(size - 1) < 1e-6).toBe(true);
  for (const { away, size } of places(far)) expect(away - radius > 250 && Math.abs(size - 2) < 1e-6).toBe(true);
  scatter.cull(frustum, false);
  expect(drawn()).toEqual(all);
  expect([mesh.visible, near.visible, far.visible]).toEqual([true, false, false]);
});
