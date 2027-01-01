import { BatchedMesh, type Group, MeshLambertMaterial, type Raycaster, Sphere, Vector3 } from "three";
import type { Figure } from "./rig";

// 町にいる全員の部品を、1 つの BatchedMesh にまとめて描く。描く回数は、人が何人いても 1 回になる。
// 人ごとに部品の形を足し、毎フレーム、関節の行列を部品に写す。

// はじめに空けておく広さ（およそ 8 人分）。足りなくなったら、町を出た人の跡を詰め、それでも足りなければ GROWTH 倍に広げる。
const PARTS = 140, VERTICES = 40_000, INDICES = 60_000;
const GROWTH = 1.5;

type Part = { readonly joint: Group; readonly geometry: number; readonly instance: number };

export class Crowd {
  private readonly material = new MeshLambertMaterial({ vertexColors: true });
  readonly mesh = new BatchedMesh(PARTS, VERTICES, INDICES, this.material);
  private vertices = VERTICES;
  private indices = INDICES;
  private readonly parts = new Map<Figure, readonly Part[]>();

  constructor() {
    // 全体を囲む球は、人が歩くたびに変わる。部品ごとに、画面に入るかを見る（BatchedMesh の perObjectFrustumCulled）。
    this.mesh.frustumCulled = false;
    // 光線を当てる（at）ときも、全体を囲む球は使わない。three.js は球を 1 回だけ計算するので、歩いて球の外に出た人に当たらなくなる。
    this.mesh.boundingSphere = new Sphere(new Vector3(), Infinity);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  add(figure: Figure): void {
    this.reserve(figure);
    this.parts.set(figure, figure.parts.map(({ joint, geometry }) => {
      const id = this.mesh.addGeometry(geometry);
      geometry.dispose();
      return { joint: figure.joints[joint], geometry: id, instance: this.mesh.addInstance(id) };
    }));
    this.mesh.visible = true;
  }

  remove(figure: Figure): void {
    for (const { geometry } of this.parts.get(figure) ?? []) this.mesh.deleteGeometry(geometry);
    this.parts.delete(figure);
    this.mesh.visible = this.parts.size > 0;
  }

  // 全員の色を times 倍にする。シェーダーは替わらない。
  brighten(times: number): void {
    this.material.color.setScalar(times);
  }

  // 今の姿勢と位置で描く。
  place(figure: Figure): void {
    figure.root.updateMatrixWorld(true);
    for (const { joint, instance } of this.parts.get(figure) ?? []) {
      this.mesh.setMatrixAt(instance, joint.matrixWorld);
      this.mesh.setVisibleAt(instance, joint.visible);
    }
  }

  hide(figure: Figure): void {
    for (const { instance } of this.parts.get(figure) ?? []) this.mesh.setVisibleAt(instance, false);
  }

  // 光線がいちばん手前で当たる人と、そこまでの距離。だれにも当たらなければ null。
  at(caster: Raycaster): { readonly figure: Figure; readonly distance: number } | null {
    const hit = caster.intersectObject(this.mesh, false)[0];
    if (hit === undefined) return null;
    for (const [figure, parts] of this.parts) {
      if (parts.some(({ instance }) => instance === hit.batchId)) return { figure, distance: hit.distance };
    }
    return null;
  }

  private reserve({ parts }: Figure): void {
    const { mesh } = this;
    const vertices = parts.reduce((sum, { geometry }) => sum + geometry.getAttribute("position").count, 0);
    const indices = parts.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? 0), 0);
    const short = () => mesh.unusedVertexCount < vertices || mesh.unusedIndexCount < indices;
    if (short()) mesh.optimize();
    if (short()) {
      this.vertices = Math.ceil(this.vertices * GROWTH) + vertices;
      this.indices = Math.ceil(this.indices * GROWTH) + indices;
      mesh.setGeometrySize(this.vertices, this.indices);
    }
    if (mesh.instanceCount + parts.length > mesh.maxInstanceCount) mesh.setInstanceCount(Math.ceil(mesh.maxInstanceCount * GROWTH) + parts.length);
  }
}
