import { type Camera, type Fog, Group, type Scene, type Vector3, type WebGLRenderer } from "three";
import type { Light } from "../daylight";
import { type Backdrop, backdrop } from "../lookout3d/backdrop";
import type { prepareScenery } from "../lookout3d/lookout";

// 自分の目線で見る、空・雲・遠くの山と海。初めて目線にしたときに作り、あとは出し入れだけをする（GPU の物を作り直さない）。
// 斜め上からの見え方では、空が画面に入らないので出さない。
export class Horizon {
  private readonly root = new Group();
  private far: Backdrop | undefined;
  private filled = false;

  constructor(private readonly scene: Scene, private readonly renderer: WebGLRenderer, private readonly camera: Camera) {
    this.root.visible = false;
    scene.add(this.root);
  }

  // 空を作り、山と雲が届いていれば足す。毎フレーム呼んでよい。足し終えたら true。
  prepare(packed: ReturnType<ReturnType<typeof prepareScenery>>, light: Light): boolean {
    if (this.far === undefined) {
      this.far = backdrop(light);
      this.root.add(...this.far.parts);
    }
    if (this.filled || packed === undefined) return this.filled;
    this.filled = true;
    this.far.add(packed);
    this.root.add(...this.far.parts);
    // 初めて見せたときに画面が止まらないように、シェーダーを先に作っておく。
    this.renderer.compile(this.root, this.camera, this.scene);
    return true;
  }

  shine(light: Light): void {
    this.far?.shine(light);
  }

  // 見せている間は、遠い霧を返す。空は、いつもカメラのまわりに置く。
  show(shown: boolean, eye: Vector3, skyOnly = false): Fog | undefined {
    const { far } = this;
    this.root.visible = shown && far !== undefined;
    if (!shown || !far) return undefined;
    far.sky.position.copy(eye);
    for (const part of far.parts) part.visible = !skyOnly || part === far.sky;
    return skyOnly ? undefined : far.fog;
  }
}
