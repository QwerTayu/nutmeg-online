import { Group, type Material, Mesh, type Object3D, type PerspectiveCamera, PointLight, type Scene, type WebGLRenderer } from "three";
import { Grid } from "../voxel/grid";
import { pack } from "./pack";
import { Room, fadedOf } from "./room";

// 部屋の中を描くシェーダーを、部屋に入る前に作っておく。
// three.js は、点の光の数が違うと別のシェーダーを作る。屋外には点の光がないので、部屋に初めて入ると、住人も含めて全部を作ることになり、画面が止まる。
// シェーダーは、使っている材質が 1 つもなくなると片付けられる。部屋の材質は出るたびに捨てるので、ここで同じ種類の材質を 1 つずつ持ち続ける。

// 部屋に出てくる材質を 1 つずつ使った、小さい部屋。
const PANE = { x: 0, y: 0, z: 0, w: 1, h: 1 };
const sample = () => pack({
  parts: [{
    at: { x: 0, z: 0, turn: 0 },
    pieces: [{ grid: new Grid(0, 0, 0, 1, 0, 0).set(0, 0, 0, "timber:1").set(1, 0, 0, "glow:1"), at: [[0, 0, 0]] }],
    glass: [PANE], sign: { ...PANE, text: "" }, screens: [],
  }],
  glows: [],
});

// three.js のシェーダー。isReady は、できあがったかを、画面を止めずに聞く（@types/three には、まだない）。
// getUniforms は、初めて使うときに GPU の側から中の変数の一覧をもらい、覚えておく。できあがっていても、1 つに 10〜20 ms 止まることがある。
type Program = { readonly isReady: () => boolean; readonly getUniforms: () => unknown };

// 1 フレームのうち、初めて使うときの処理にあてる時間（ms）。1 つでこれを超えても、1 フレームに 1 つは進める。
const WARM_MS = 4;

export class RoomShaders {
  // 部屋に出てくる材質と、それを透かしたもの。
  private readonly spare = new Group();
  // 点の光の数ごとの、作ったシェーダー。
  private readonly made = new Map<number, readonly Program[]>();
  // 作ったもののうち、まだ初めて使うときの処理をしていないもの。
  private fresh: Program[] = [];

  // others は、部屋の中でも描く、部屋のほかの物（住人）。
  constructor(private readonly renderer: WebGLRenderer, private readonly camera: PerspectiveCamera, private readonly scene: Scene, private readonly others: Object3D) {
    const plain: Mesh[] = [];
    new Room(sample()).group.traverse(part => { if (part instanceof Mesh) plain.push(part); });
    this.spare.add(...plain, ...plain.map(({ geometry, material }) => new Mesh(geometry, fadedOf(material as Material))));
    // 端末が描画をいったん止めて戻すと（スマホでほかのアプリに切り替えたときなど）、シェーダーは全部消えている。
    renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.made.clear();
      this.fresh = [];
    });
  }

  // 点の光が lights 個の部屋を、画面を止めずに描けるか。初めて聞かれたときに作り始める。
  ready(lights: number): boolean {
    let programs = this.made.get(lights);
    if (programs === undefined) {
      this.made.set(lights, programs = this.make(lights));
      this.fresh.push(...programs);
    }
    return !programs.some(program => this.fresh.includes(program));
  }

  // 毎フレーム呼ぶ。できあがったものから、初めて使うときの処理を少しずつ済ませる。できあがりは待たない（WebGL の KHR_parallel_shader_compile）。
  warm(): void {
    for (const start = performance.now(); performance.now() - start < WARM_MS;) {
      const program = this.fresh.find(each => each.isReady());
      if (program === undefined) return;
      this.fresh = this.fresh.filter(each => each !== program);
      program.getUniforms();
    }
  }

  // 部屋の中と同じ光（点の光が lights 個、霧なし）を、作る間だけ scene に置く。中にいる部屋の点の光は、数に入らないように、その間だけ消す。
  private make(lights: number): readonly Program[] {
    const { renderer, camera, scene, spare, others } = this, { fog } = scene, before = new Set(renderer.info.programs);
    const glows = new Group().add(...Array.from({ length: lights }, () => new PointLight()));
    const lit: PointLight[] = [];
    scene.traverseVisible(part => { if (part instanceof PointLight) lit.push(part); });
    for (const light of lit) light.visible = false;
    scene.add(glows);
    scene.fog = null;
    try {
      for (const part of [spare, others]) renderer.compile(part, camera, scene);
    } finally {
      scene.fog = fog;
      scene.remove(glows);
      for (const light of lit) light.visible = true;
    }
    return (renderer.info.programs ?? []).filter(program => !before.has(program)) as unknown as readonly Program[];
  }
}
