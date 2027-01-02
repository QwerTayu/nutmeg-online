import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Fog,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { type Light, NOON, hazeOf } from "../daylight";
import type { scenery } from "./scenery";

// 空・雲・遠くの山と海と、遠い霧。見晴らし台（lookout.ts）と、自分の目線の町（client/src/eyes3d/）で使う。
// 置く（scene に足す）のと隠すのは、使う側がする。

// 白い雲に当たる光の色。斜めに当たる主の光は、半分に数える。
const cloudy = ({ skyC, hemi, keyC, key }: Light) => skyC.clone().multiplyScalar(hemi).add(keyC.clone().multiplyScalar(key / 2));
const CLOUDY_NOON = cloudy(NOON);

// 空。見本（docs/design/voxel/src/air.js）のドームと同じ塗り方。地平線の色は霧の色にそろえる。
export function dome() {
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

// Worker が作った頂点を、three.js の部品にする。
export function partOf(data: ReturnType<typeof scenery>["land"], unlit = false) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(data.position, 3));
  for (const key of ["normal", "color"] as const) g.setAttribute(key, new BufferAttribute(data[key], 4, true));
  g.setIndex(new BufferAttribute(data.index, 1));
  const Material = unlit ? MeshBasicMaterial : MeshLambertMaterial;
  const part = new Mesh(g, new Material({ vertexColors: true }));
  part.frustumCulled = false;
  return part;
}

// 空と遠景は、押した所や、人の手前にある物を探すときに見ない（Raycaster が当たりを調べない）。10 万の三角形を、押すたびに調べてしまう。
const behind = <T extends Mesh>(part: T): T => Object.assign(part, { raycast: () => {} });

export type Backdrop = ReturnType<typeof backdrop>;
export function backdrop(light = NOON) {
  const { sky, shine: shineSky } = dome(), fog = new Fog(0, 800, 5600);
  const parts: Mesh<BufferGeometry, MeshBasicMaterial | MeshLambertMaterial | ShaderMaterial>[] = [behind(sky)];
  let clouds: MeshBasicMaterial | undefined;
  // 時刻の光にする。山は、町と同じ光を受ける。雲は光を受けない材質なので、色を昼との比で替える。
  function shine(next: Light) {
    light = next;
    shineSky(light);
    fog.color.copy(hazeOf(light));
    const { r, g, b } = cloudy(light);
    clouds?.color.setRGB(r / CLOUDY_NOON.r, g / CLOUDY_NOON.g, b / CLOUDY_NOON.b);
  }
  shine(light);
  return {
    sky, fog, shine,
    // 空と、届いていれば山と雲。
    parts: parts as readonly Mesh[],
    add(packed: Pick<ReturnType<typeof scenery>, "land" | "clouds">) {
      const puffs = partOf(packed.clouds, true);
      clouds = puffs.material as MeshBasicMaterial;
      shine(light);
      parts.push(behind(partOf(packed.land)), behind(puffs));
    },
    dispose() {
      for (const part of parts) {
        part.removeFromParent();
        part.geometry.dispose();
        part.material.dispose();
      }
    },
    // 確かめるときに読む、空の真ん中と雲の色。
    painted: () => ({ dome: sky.material.uniforms.mid!.value.getHexString() as string, clouds: clouds?.color.getHexString() }),
  };
}
