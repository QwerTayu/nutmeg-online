import type { PerspectiveCamera, Scene } from "three";
import { NOON } from "../daylight";
import { TOWER } from "../town3d-world/places";
import type { TownWorld } from "../town3d-world/world";
import type { Builder } from "../town3d-world/builder";
import { backdrop, partOf } from "./backdrop";
import { scenery } from "./scenery";
import { EYE, fov, south, type View } from "./turn";

type Packed = ReturnType<typeof scenery>;

// 階段で先に頼み、頂点だけを次の登りにも使う。部屋と同じく、失敗や時間切れのときは画面で作る。
export function prepareScenery(builder: Builder) {
  let packed: Packed | undefined, lost = false;
  void builder("scenery").then(data => { packed ??= data; }, error => {
    console.error(error);
    lost = true;
  });
  return (expired: boolean) => {
    if (lost || expired) packed ??= scenery();
    return packed;
  };
}

// 入ってから出るまでの 1 回分。Worker の返事を待つ間に降りても、あとで町に形を足さない。
export function lookout(
  scene: Scene,
  camera: PerspectiveCamera,
  { tower, smokeCloud }: Pick<TownWorld, "tower" | "smokeCloud">,
  source: Builder | Packed,
  light = NOON,
) {
  const { fog, background } = scene,
    old = camera.clone();
  const towerShown = tower.visible,
    smokeShown = smokeCloud.visible;
  const far = backdrop(light), { sky } = far;
  let rail: ReturnType<typeof partOf> | undefined;
  sky.position.set(TOWER[0], EYE, TOWER[1]);
  scene.background = null;
  scene.fog = far.fog;
  tower.visible = smokeCloud.visible = false;
  scene.add(sky);
  let closed = false;
  function frame({ yaw, pitch }: View) {
    if (closed) return;
    const a = (yaw * Math.PI) / 180,
      p = (pitch * Math.PI) / 180;
    camera.position.copy(sky.position);
    camera.lookAt(TOWER[0] + Math.sin(a) * Math.cos(p), EYE - Math.sin(p), TOWER[1] - Math.cos(a) * Math.cos(p));
    camera.fov = fov(camera.aspect);
    camera.far = 9000;
    camera.clearViewOffset();
    camera.updateMatrixWorld();
  }
  frame(south());
  function dispose() {
    if (closed) return;
    closed = true;
    far.dispose();
    rail?.removeFromParent();
    rail?.geometry.dispose();
    rail?.material.dispose();
    scene.fog = fog;
    scene.background = background;
    tower.visible = towerShown;
    smokeCloud.visible = smokeShown;
    camera.copy(old);
  }
  function add(packed: Packed) {
    if (closed) return;
    far.add(packed);
    rail = partOf(packed.rail);
    scene.add(...far.parts, rail);
  }
  async function build() {
    try {
      add(typeof source === "function" ? await source("scenery") : source);
    } catch (error) {
      dispose();
      throw error;
    }
  }
  const ready = build();
  // 手すりは、町と同じ光を受ける。
  const { shine, painted } = far;
  return { frame, shine, ready, dispose, painted };
}
