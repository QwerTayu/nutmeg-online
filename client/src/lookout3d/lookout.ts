import { DAYLIGHT } from "@nutmeg/shared";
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
import { TOWER } from "../town3d-world/places";
import type { TownWorld } from "../town3d-world/world";
import type { Builder } from "../town3d-world/builder";
import type { scenery } from "./scenery";
import { EYE, fov, south, type View } from "./turn";

const DAY = DAYLIGHT.day;
// 空。見本（docs/design/voxel/src/air.js）のドームと同じ塗り方。地平線の色は霧の色にそろえる。
function dome(horizon: Color) {
  const u = {
    top: { value: new Color(DAY.top) },
    mid: { value: new Color(DAY.mid) },
    low: { value: horizon },
    sun: { value: new Vector3(...DAY.sun).normalize() },
    sunC: { value: new Color(DAY.sunC) },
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
  return m;
}

function mesh(data: ReturnType<typeof scenery>["land"], unlit = false) {
  const g = new BufferGeometry();
  for (const key of ["position", "normal", "color"] as const) g.setAttribute(key, new BufferAttribute(data[key], 3));
  g.setIndex(new BufferAttribute(data.index, 1));
  const Material = unlit ? MeshBasicMaterial : MeshLambertMaterial;
  const part = new Mesh(g, new Material({ vertexColors: true }));
  part.frustumCulled = false;
  return part;
}

// 入ってから出るまでの 1 回分。Worker の返事を待つ間に降りても、あとで町に形を足さない。
export function lookout(
  scene: Scene,
  camera: PerspectiveCamera,
  { tower, smokeCloud }: Pick<TownWorld, "tower" | "smokeCloud">,
  builder: Builder,
) {
  const { fog, background } = scene,
    old = camera.clone();
  const towerShown = tower.visible,
    smokeShown = smokeCloud.visible;
  const horizon = fog instanceof Fog ? fog.color.clone() : new Color(DAY.low).lerp(new Color(DAY.mid), 0.45);
  const sky = dome(horizon);
  sky.position.set(TOWER[0], EYE, TOWER[1]);
  scene.background = null;
  scene.fog = new Fog(horizon, 800, 5600);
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
  const ready = builder("scenery")
    .then(({ land, clouds, rail }) => {
      if (closed) return;
      parts.push(mesh(land), mesh(clouds, true), mesh(rail));
      scene.add(...parts);
    })
    .catch((error) => {
      dispose();
      throw error;
    });
  return { frame, ready, dispose };
}
