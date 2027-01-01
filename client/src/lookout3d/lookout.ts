import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Fog,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { type Light, NOON, hazeOf } from "../daylight";
import { TOWER } from "../town3d-world/places";
import type { TownWorld } from "../town3d-world/world";
import type { Builder } from "../town3d-world/builder";
import { scenery } from "./scenery";
import { EYE, fov, south, type View } from "./turn";

// 白い雲に当たる光の色。斜めに当たる主の光は、半分に数える。
const cloudy = ({ skyC, hemi, keyC, key }: Light) => skyC.clone().multiplyScalar(hemi).add(keyC.clone().multiplyScalar(key / 2));
const CLOUDY_NOON = cloudy(NOON);

// 空。見本（docs/design/voxel/src/air.js）のドームと同じ塗り方。地平線の色は霧の色にそろえる。
function dome() {
  const u = {
    top: { value: new Color() },
    mid: { value: new Color() },
    low: { value: new Color() },
    sun: { value: new Vector3() },
    sunC: { value: new Color() },
  };
  const m = new Mesh(
    new SphereGeometry(8000, 32, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: u,
      vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 d; uniform vec3 top, mid, low, sun, sunC;
      void main(){ vec3 n = normalize(d); float y = max(n.y, 0.0);
        vec3 c = mix(low, mid, smoothstep(0.0, 0.2, y)); c = mix(c, top, smoothstep(0.14, 0.6, y));
        float a = max(dot(n, sun), 0.0); c += sunC * (pow(a, 24.0) * 0.22 + pow(a, 5.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 3; // 町と海のあとに描き、隠れる分を塗らない
  return {
    sky: m,
    shine: (light: Light) => {
      u.top.value.copy(light.top);
      u.mid.value.copy(light.mid);
      u.sun.value.copy(light.sun);
      u.low.value.copy(hazeOf(light));
      // 太陽のまわりの明るさは、主の光の強さに合わせる。月の光は弱い。
      u.sunC.value.copy(light.sunC).multiplyScalar(light.key / NOON.key);
    },
  };
}

function mesh(data: ReturnType<typeof scenery>["land"], unlit = false) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(data.position, 3));
  for (const key of ["normal", "color"] as const) g.setAttribute(key, new BufferAttribute(data[key], 4, true));
  g.setIndex(new BufferAttribute(data.index, 1));
  const Material = unlit ? MeshBasicMaterial : MeshLambertMaterial;
  const part = new Mesh(g, new Material({ vertexColors: true }));
  part.frustumCulled = false;
  return part;
}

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
  const { sky, shine: shineSky } = dome(), haze = new Fog(0, 800, 5600);
  let clouds: MeshBasicMaterial | undefined;
  sky.position.set(TOWER[0], EYE, TOWER[1]);
  scene.background = null;
  scene.fog = haze;
  tower.visible = smokeCloud.visible = false;
  scene.add(sky);
  let closed = false;
  const parts: ReturnType<typeof mesh>[] = [];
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
    for (const part of [sky, ...parts]) {
      part.removeFromParent();
      part.geometry.dispose();
      part.material.dispose();
    }
    scene.fog = fog;
    scene.background = background;
    tower.visible = towerShown;
    smokeCloud.visible = smokeShown;
    camera.copy(old);
  }
  // 時刻の光にする。山と手すりは、町と同じ光を受ける。雲は光を受けない材質なので、色を昼との比で替える。
  function shine(next: Light) {
    light = next;
    shineSky(light);
    haze.color.copy(hazeOf(light));
    const { r, g, b } = cloudy(light);
    clouds?.color.setRGB(r / CLOUDY_NOON.r, g / CLOUDY_NOON.g, b / CLOUDY_NOON.b);
  }
  shine(light);
  function add(packed: Packed) {
    if (closed) return;
    const puffs = mesh(packed.clouds, true);
    clouds = puffs.material as MeshBasicMaterial;
    shine(light);
    parts.push(mesh(packed.land), puffs, mesh(packed.rail));
    scene.add(...parts);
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
  // 確かめるときに読む、空の真ん中と雲の色。
  const painted = () => ({ dome: sky.material.uniforms.mid!.value.getHexString() as string, clouds: clouds?.color.getHexString() });
  return { frame, shine, ready, dispose, painted };
}
