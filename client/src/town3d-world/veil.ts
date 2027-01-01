import { type Group, type InstancedMesh, type Material, Matrix4, Mesh, MeshLambertMaterial, type PerspectiveCamera, Vector3 } from "three";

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
// PARTS の真ん中の高さと、真ん中からいちばん遠い点までの長さ。
const MIDDLE = 19.5;
const SPREAD = Math.hypot(26 - MIDDLE, 6);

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
  private readonly middle = new Vector3();
  // 前に調べたときのカメラと足元と、調べた濃さになり終えたか。
  private readonly seenFrom = new Matrix4();
  private seenFeet: Vector3 | undefined;
  private settled = false;

  add(thing: Veiled): void {
    this.things.add(thing);
    this.settled = false;
  }
  remove(thing: Veiled): void {
    this.things.delete(thing);
    this.settled = false;
    this.faint.delete(thing);
  }
  // 物が動いたか、隠すかどうかの決まりが変わった。次のフレームで調べ直す。
  recheck(): void {
    this.settled = false;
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
  // 物は数百あるので、カメラと足元と物が前と同じ間（放置して立っている間）は、調べ直さない。水に浮かぶ船の揺れでは、調べ直さない。
  update(camera: PerspectiveCamera, feet: Vector3 | undefined, seconds: number): void {
    const { eye, points, middle, seenFeet } = this;
    const same = this.seenFrom.equals(camera.matrixWorld) && (feet === undefined ? seenFeet === undefined : seenFeet?.equals(feet) === true);
    if (same && this.settled) return;
    this.seenFrom.copy(camera.matrixWorld);
    this.seenFeet = feet?.clone();
    this.settled = true;
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (feet !== undefined) {
      PARTS.forEach(([up, across], i) => points[i]!.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(across).add(feet).setY(feet.y + up));
      middle.copy(feet).setY(feet.y + MIDDLE);
    }
    for (const thing of this.things) {
      const was = this.faint.get(thing) ?? 1, goal = feet !== undefined && beside(thing.center, eye, middle) <= thing.radius + SPREAD && points.some(point => cuts(thing, eye, point)) ? FAINT : 1;
      if (was === goal) continue;
      const step = (seconds / FADE_SECONDS) * (1 - FAINT), now = goal < was ? Math.max(goal, was - step) : Math.min(goal, was + step);
      if (now === 1) this.faint.delete(thing);
      else this.faint.set(thing, now);
      thing.fade(now);
      if (now !== goal) this.settled = false;
    }
  }
}

// 点 center と、eye から point への視線との距離。
function beside(center: Vector3, eye: Vector3, point: Vector3): number {
  const along = Math.max(0, Math.min(1, ((center.x - eye.x) * (point.x - eye.x) + (center.y - eye.y) * (point.y - eye.y) + (center.z - eye.z) * (point.z - eye.z)) / eye.distanceToSquared(point)));
  return Math.hypot(eye.x + (point.x - eye.x) * along - center.x, eye.y + (point.y - eye.y) * along - center.y, eye.z + (point.z - eye.z) * along - center.z);
}
// eye から point への視線を、物がさえぎっているか。
function cuts({ center, radius, blockedAt }: Veiled, eye: Vector3, point: Vector3): boolean {
  if (beside(center, eye, point) > radius) return false;
  const hit = blockedAt(eye, point);
  return hit !== null && hit < eye.distanceTo(point) - NEAR;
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
        // 半透明の間に時刻の光が替わっていたら、自分で光る明るさを引き継ぐ。
        if (was instanceof MeshLambertMaterial) was.emissiveIntensity = (mesh.material as MeshLambertMaterial).emissiveIntensity;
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
