import { type Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Quaternion, Sphere, Vector3 } from "three";
import type { Placement, VoxelGroup } from "../voxel/grid";
import { type Bulk, blockedAt } from "./shape";
import { type Veiled, fader } from "./veil";

// 影の絵（world.ts）を描くときだけ使う層。住人など、ここに入れない物は影の絵に写らない。
export const CASTER_LAYER = 1;
// 自分の目線のときだけ、カメラに見せる層。斜め上から見えないので省いた面（shape.ts の rest）を入れる。
export const EYES_LAYER = 2;
// 省いた面を、自分の目線だけに出す。影の絵には入れない（斜め上から見る町の影を変えない）。
export function eyesOnly<T extends Mesh>(part: T): T {
  part.layers.set(EYES_LAYER);
  part.castShadow = false;
  return part;
}

const UP = new Vector3(0, 1, 0);
export const matrixOf = ([x, y, z, turn = 0, scale = 1]: Placement): Matrix4 =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(scale, scale, scale));
export function boundsOf(shape: Group): Sphere {
  const all = new Sphere().makeEmpty();
  for (const child of shape.children) if (child instanceof Mesh) all.union(child.geometry.boundingSphere ?? new Sphere());
  return all;
}

// 1 回で描く分の並び。行列は変わらないので、並びが前と違うところだけを GPU に送る。
class Row {
  readonly matrices: InstancedBufferAttribute;
  readonly meshes: InstancedMesh[] = [];
  // matrices の行列が、何番目の物のものか。
  private readonly order: Int32Array;
  private count = 0;
  private first = -1;

  constructor(private readonly all: readonly Matrix4[]) {
    this.matrices = new InstancedBufferAttribute(new Float32Array(all.length * 16), 16);
    this.order = new Int32Array(all.length).fill(-1);
  }
  // まとめて描く部品を足す。どの部品も、同じ行列の並びを使う。
  add({ geometry, material, receiveShadow }: Mesh): InstancedMesh {
    const mesh = Object.assign(new InstancedMesh(geometry, material, 0), { receiveShadow, frustumCulled: false, visible: false });
    mesh.instanceMatrix = this.matrices;
    this.meshes.push(mesh);
    return mesh;
  }
  begin(): void {
    this.count = 0;
    this.first = -1;
  }
  push(i: number): void {
    const n = this.count++;
    if (this.order[n] === i) return;
    if (this.first < 0) this.first = n;
    this.order[n] = i;
    this.all[i]!.toArray(this.matrices.array, n * 16);
  }
  end(): void {
    const { count, first, matrices } = this;
    for (const mesh of this.meshes) {
      mesh.count = count;
      mesh.visible = count > 0;
    }
    if (first < 0) return;
    matrices.addUpdateRange(first * 16, (count - first) * 16);
    matrices.needsUpdate = true;
  }
}
// 自分の目線で見ているときの、目の場所と、ボクセルの形を見分けられる距離。
export type Gaze = { readonly eye: Vector3; readonly sharp: number };

// 離れるときは 1 ボクセルが 1.4 CSS px を切った所で粗くする。戻るときは約 1.52 px まで待つ。
// 横 844×390 で等倍の木なら、切り替えの間隔は約 20 ボクセル（ほぼ 1 マス）。
const RETURN = 0.92;

// 同じ形をたくさん置く。画面に映る分だけを、1 回でまとめて描く。
// three.js の InstancedMesh は、全部を描くか何も描かないかなので、映るものの行列だけを前に詰めて、数を減らす。
export class Scatter {
  readonly group = new Group();
  // 1 つずつ半透明にできる物（veil.ts に渡す）。
  readonly veiled: readonly Veiled[];
  private readonly matrices: readonly Matrix4[];
  private readonly spheres: readonly Sphere[];
  // 置いた大きさ。
  private readonly sizes: readonly number[];
  // 今、まとめて描かずに 1 つだけ別に描いている（半透明の）もの。
  private readonly apart = new Map<number, { readonly group: Group; readonly fade: (opacity: number) => void }>();
  // 斜め上から見る形の並び。
  private readonly above: Row;
  // 自分の目線で見る形の並び（fillIn）。near は近くの物、far は遠くの粗い物。
  private near: Row | undefined;
  private far: { row: Row; active: Uint8Array } | undefined;
  // 同じ縦横比のまま画面の高さだけ変わっても、距離を判定し直す。
  private sharp: number | undefined;
  // 別に描くものが変わって、並べ直しが要るか。
  private stale = true;

  constructor(private readonly shape: VoxelGroup, bulk: Bulk, at: readonly Placement[], { shadow = true } = {}) {
    this.matrices = at.map(matrixOf);
    this.sizes = at.map(([, , , , scale = 1]) => scale);
    const bounds = boundsOf(shape);
    this.spheres = this.matrices.map(m => bounds.clone().applyMatrix4(m));
    this.above = new Row(this.matrices);
    const parts = shape.children.filter(child => child instanceof Mesh);
    this.group.add(...parts.map(part => this.above.add(part)));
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

  // 自分の目線で見る形を足す。自分の目線では半透明にしないので、1 つずつ別に描く方（fade）には足さない。
  // near は、斜め上から見えない面も合わせた形。far は、coarse 倍に広げて置く粗い形。
  fillIn(near: Group, far: Group | null, coarse = 1): void {
    const row = (shape: Group, matrices: readonly Matrix4[]) => {
      const made = new Row(matrices);
      for (const part of shape.children) if (part instanceof Mesh) this.group.add(made.add(part));
      return made;
    };
    this.near = row(near, this.matrices);
    this.far = far === null ? undefined : {
      row: row(far, this.matrices.map(m => m.clone().scale(new Vector3(coarse, coarse, coarse)))),
      active: new Uint8Array(this.matrices.length),
    };
    this.stale = true;
  }

  // 画面に映るものだけを並べ直す。毎フレーム呼ぶ。moved は、前に呼んだときからカメラが動いたか。gaze は、自分の目線で見ているときだけ渡す。
  // 放置して立っている間は、何も計算せず、何も送らない。
  cull(frustum: Frustum, moved: boolean, gaze?: Gaze): void {
    const { above, near, far } = this, gazing = gaze !== undefined && near !== undefined;
    const sharp = gazing ? gaze.sharp : undefined;
    if (!moved && !this.stale && sharp === this.sharp) return;
    this.stale = false;
    if (!gazing && this.sharp !== undefined) far?.active.fill(0);
    this.sharp = sharp;
    above.begin();
    near?.begin();
    far?.row.begin();
    this.spheres.forEach((sphere, i) => {
      if (this.apart.has(i) || !frustum.intersectsSphere(sphere)) return;
      if (!gazing) above.push(i);
      // 大きくして置いた物は、その分、遠くからでもボクセルの形が分かる。
      else if (far) {
        const limit = gaze.sharp * this.sizes[i]! * (far.active[i] ? RETURN : 1);
        const distant = sphere.center.distanceTo(gaze.eye) - sphere.radius > limit;
        far.active[i] = Number(distant);
        (distant ? far.row : near).push(i);
      } else near.push(i);
    });
    above.end();
    near?.end();
    far?.row.end();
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
      this.stale = true;
      this.group.add(group);
    }
    one.fade(opacity);
    if (opacity < 1) return;
    this.group.remove(one.group);
    this.apart.delete(i);
    this.stale = true;
  }
}
