import { type Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Quaternion, Sphere, Vector3 } from "three";
import type { Placement, VoxelGroup } from "../voxel/grid";
import { type Bulk, blockedAt } from "./shape";
import { type Veiled, fader } from "./veil";

// 影の絵（world.ts）を描くときだけ使う層。住人など、ここに入れない物は影の絵に写らない。
export const CASTER_LAYER = 1;

const UP = new Vector3(0, 1, 0);
export const matrixOf = ([x, y, z, turn = 0, scale = 1]: Placement): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(scale, scale, scale));
export function boundsOf(shape: Group): Sphere {
  const all = new Sphere().makeEmpty();
  for (const child of shape.children) if (child instanceof Mesh) all.union(child.geometry.boundingSphere ?? new Sphere());
  return all;
}

// 同じ形をたくさん置く。画面に映る分だけを、1 回でまとめて描く。
// three.js の InstancedMesh は、全部を描くか何も描かないかなので、映るものの行列だけを前に詰めて、数を減らす。
export class Scatter {
  readonly group = new Group();
  // 1 つずつ半透明にできる物（veil.ts に渡す）。
  readonly veiled: readonly Veiled[];
  private readonly matrices: readonly Matrix4[];
  private readonly spheres: readonly Sphere[];
  // 今、まとめて描かずに 1 つだけ別に描いている（半透明の）もの。
  private readonly apart = new Map<number, { readonly group: Group; readonly fade: (opacity: number) => void }>();
  private readonly meshes: readonly InstancedMesh[];
  private readonly shown: InstancedBufferAttribute;

  constructor(private readonly shape: VoxelGroup, bulk: Bulk, at: readonly Placement[], { shadow = true } = {}) {
    this.matrices = at.map(matrixOf);
    const bounds = boundsOf(shape);
    this.spheres = this.matrices.map(m => bounds.clone().applyMatrix4(m));
    this.shown = new InstancedBufferAttribute(new Float32Array(at.length * 16), 16);
    const parts = shape.children.filter(child => child instanceof Mesh);
    this.meshes = parts.map(part => {
      const mesh = new InstancedMesh(part.geometry, part.material, 0);
      mesh.instanceMatrix = this.shown;
      mesh.receiveShadow = part.receiveShadow;
      mesh.frustumCulled = false;
      return mesh;
    });
    this.group.add(...this.meshes);
    // 影の絵には、画面に映らないものも全部入れる。
    if (shadow) for (const part of parts) {
      if (!part.castShadow) continue;
      const all = new InstancedMesh(part.geometry, part.material, at.length);
      this.matrices.forEach((m, i) => all.setMatrixAt(i, m));
      all.castShadow = true;
      all.frustumCulled = false;
      all.layers.set(CASTER_LAYER);
      this.group.add(all);
    }
    const inverse = this.matrices.map(m => m.clone().invert()), a = new Vector3(), b = new Vector3();
    this.veiled = this.spheres.map(({ center, radius }, i) => ({
      center, radius,
      blockedAt: (from, to) => {
        const hit = blockedAt(bulk, a.copy(from).applyMatrix4(inverse[i]!), b.copy(to).applyMatrix4(inverse[i]!));
        return hit === null ? null : hit * (at[i]![4] ?? 1);
      },
      fade: opacity => this.fade(i, opacity),
    }));
  }

  // 画面に映るものだけを並べ直す。カメラか、別に描くものが変わったときに呼ぶ。
  cull(frustum: Frustum): void {
    let n = 0;
    this.spheres.forEach((sphere, i) => {
      if (this.apart.has(i) || !frustum.intersectsSphere(sphere)) return;
      this.matrices[i]!.toArray(this.shown.array, n++ * 16);
    });
    for (const mesh of this.meshes) {
      mesh.count = n;
      mesh.visible = n > 0;
    }
    this.shown.clearUpdateRanges();
    this.shown.addUpdateRange(0, n * 16);
    this.shown.needsUpdate = true;
  }

  private fade(i: number, opacity: number): void {
    let one = this.apart.get(i);
    if (one === undefined) {
      const group = new Group();
      for (const part of this.shape.children) if (part instanceof Mesh) {
        const mesh = new Mesh(part.geometry, part.material);
        mesh.receiveShadow = part.receiveShadow;
        group.add(mesh);
      }
      this.matrices[i]!.decompose(group.position, group.quaternion, group.scale);
      this.apart.set(i, one = { group, fade: fader(group) });
      this.group.add(group);
    }
    one.fade(opacity);
    if (opacity < 1) return;
    this.group.remove(one.group);
    this.apart.delete(i);
  }
}
