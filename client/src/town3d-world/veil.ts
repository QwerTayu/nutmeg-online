import { type Group, type InstancedMesh, type Material, Mesh, type PerspectiveCamera, Vector3 } from "three";

// 自分とカメラの間にある物を、半透明にする。見本（docs/design/voxel/src/town.js の reveal）と同じ濃さ。
// 見本は、物を囲む箱に視線が当たるかで決める。ここでは、物のかさ（shape.ts の Bulk）に当たるかで決め、
// 屋根の上の空きや葡萄棚の柱の間から自分が見えているときは、半透明にしない。

// 半透明のときの濃さ。
const FAINT = 0.16;
// 濃さを変え終えるまでの秒。
const FADE_SECONDS = 0.2;
// 自分からこの距離（ボクセル）より近いところで当たっても、隠したとは見ない。扉の前や壁ぎわに立っただけで、建物が消えないようにする。
const NEAR = 14;
// 自分の、見えていてほしいところ。足元からの高さと、画面の横へのずれ（ボクセル）。頭と胸の、左右の端。
const PARTS = [[26, -6], [26, 6], [13, -6], [13, 6]] as const;

export type Veiled = {
  // 物を囲む球。視線から離れた物を、すぐに除くため。
  readonly center: Vector3;
  readonly radius: number;
  // from から to への線が当たるところまでの長さ。当たらなければ null。
  readonly blockedAt: (from: Vector3, to: Vector3) => number | null;
  // 濃さを変える。1 で元に戻す。
  readonly fade: (opacity: number) => void;
};

export class Veil {
  private readonly things = new Set<Veiled>();
  // 今、元の濃さでない物と、その濃さ。
  private readonly faint = new Map<Veiled, number>();
  private readonly eye = new Vector3();
  private readonly points = PARTS.map(() => new Vector3());

  add(thing: Veiled): void {
    this.things.add(thing);
  }
  remove(thing: Veiled): void {
    this.things.delete(thing);
    this.faint.delete(thing);
  }
  // 今の濃さ。元のままなら 1。
  opacity(thing: Veiled): number {
    return this.faint.get(thing) ?? 1;
  }

  faintThings(): Veiled[] {
    return [...this.faint.keys()];
  }

  // from と to の間を、own のほかの物がさえぎっているか。半透明にしている物は、透けて見えるので数えない。
  hides(from: Vector3, to: Vector3, own?: Veiled): boolean {
    return [...this.things].some(thing => thing !== own && !this.faint.has(thing) && cuts(thing, from, to));
  }

  // feet は自分の足元。いなければ undefined（どれも元に戻す）。
  update(camera: PerspectiveCamera, feet: Vector3 | undefined, seconds: number): void {
    const { eye, points } = this;
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (feet !== undefined) PARTS.forEach(([up, across], i) => points[i]!.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(across).add(feet).setY(feet.y + up));
    for (const thing of this.things) {
      const was = this.faint.get(thing) ?? 1, goal = feet !== undefined && points.some(point => cuts(thing, eye, point)) ? FAINT : 1;
      if (was === goal) continue;
      const step = (seconds / FADE_SECONDS) * (1 - FAINT), now = goal < was ? Math.max(goal, was - step) : Math.min(goal, was + step);
      if (now === 1) this.faint.delete(thing);
      else this.faint.set(thing, now);
      thing.fade(now);
    }
  }
}

// eye から point への視線を、物がさえぎっているか。
function cuts({ center, radius, blockedAt }: Veiled, eye: Vector3, point: Vector3): boolean {
  const length = eye.distanceTo(point);
  // 視線と、球の真ん中との距離
  const along = Math.max(0, Math.min(1, ((center.x - eye.x) * (point.x - eye.x) + (center.y - eye.y) * (point.y - eye.y) + (center.z - eye.z) * (point.z - eye.z)) / (length * length)));
  const dx = eye.x + (point.x - eye.x) * along - center.x, dy = eye.y + (point.y - eye.y) * along - center.y, dz = eye.z + (point.z - eye.z) * along - center.z;
  if (dx * dx + dy * dy + dz * dz > radius * radius) return false;
  const hit = blockedAt(eye, point);
  return hit !== null && hit < length - NEAR;
}

// 半透明にした材質。元の材質ごとに 1 つ作り、濃さだけを変える。
export function faintOf(material: Material, opacity: number): Material {
  const copy = material.clone();
  copy.transparent = true;
  copy.depthWrite = false;
  copy.opacity = opacity;
  return copy;
}
// root の下の Mesh を、まとめて半透明にする。root に あとから足した Mesh（看板の文字など）も一緒に変わる。
// 自分で濃さを決めている Mesh（掲示板に寄ったときに重ねる面）は、userData.ownOpacity を付けて外す。
export function fader(root: Group): (opacity: number) => void {
  const own = new Map<Mesh | InstancedMesh, Material>();
  return opacity => {
    root.traverse(thing => {
      if (!(thing instanceof Mesh) || Array.isArray(thing.material) || thing.userData.ownOpacity) return;
      const mesh = thing as Mesh, was = own.get(mesh);
      if (opacity === 1) {
        if (was === undefined) return;
        (mesh.material as Material).dispose();
        mesh.material = was;
        own.delete(mesh);
      } else if (was === undefined) {
        own.set(mesh, mesh.material as Material);
        mesh.material = faintOf(mesh.material as Material, opacity);
      } else (mesh.material as Material).opacity = opacity;
    });
  };
}
