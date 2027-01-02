import { Color, DataTexture, LinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, RedFormat, type Texture } from "three";
import { type Light, NOON } from "../daylight";
import { color } from "../voxel/grid";
import { SHORE, WATER } from "./land";
import { SIZE } from "./relief";

// 海。3 ボクセルごとの升で色を決め、筋の波と、岸の泡を動かす。見本（docs/design/voxel/src/air.js の sea）を写したもの。
// 見本との違い: 地図の左上の角が原点。泡の色 vec3(0.96, 0.97, 0.94) は design-tokens にないので、石灰の素材のいちばん明るい段で代える。

export type Sea = {
  readonly mesh: Mesh<PlaneGeometry, MeshLambertMaterial>;
  // 岸からの距離の表（land.ts の shoreline）を入れる。入れるまでは、どこも深い海の色。
  readonly shore: (distances: Uint8Array<ArrayBuffer>) => void;
  // 時刻の光の、海と空の色にする。
  readonly shine: (light: Light) => void;
  // 波と泡を、t 秒のところまで動かす。
  readonly tick: (t: number) => void;
};
const table = (data: Uint8Array<ArrayBuffer>, n: number): DataTexture => {
  const t = new DataTexture(data, n, n, RedFormat);
  t.minFilter = t.magFilter = LinearFilter;
  // 横の幅が 4 の倍数でないので、1 バイトずつ詰めて読ませる。
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};
export function sea(): Sea {
  const material = new MeshLambertMaterial();
  const u = {
    t: { value: 0 },
    deep: { value: new Color() },
    pale: { value: new Color() },
    sky: { value: new Color() },
    foam: { value: color("lime:3") },
    shore: { value: table(new Uint8Array([255]), 1) as Texture },
    margin: { value: SHORE.margin },
    size: { value: SIZE + SHORE.margin * 2 },
  };
  material.onBeforeCompile = shader => {
    for (const [name, value] of Object.entries(u)) shader.uniforms[`u_${name}`] = value;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vW; uniform float u_t, u_margin, u_size; uniform vec3 u_deep, u_pale, u_sky, u_foam; uniform sampler2D u_shore;
        float hh(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 c = floor(vW.xz / 3.0); float far = length(vW - cameraPosition), fade = 1.0 - smoothstep(500.0, 1900.0, far);
        float dist = texture2D(u_shore, (c * 3.0 + u_margin) / u_size).r * 255.0;
        vec3 w = mix(u_pale, u_deep, floor(smoothstep(4.0, 150.0, dist) * 6.0) / 6.0);
        float row = c.y, slide = c.x + hh(vec2(row, 1.0)) * 90.0 + floor(u_t * (1.5 + hh(vec2(row, 2.0)) * 2.0));
        float k = hh(vec2(floor(slide / 7.0), row + 7.0 * floor(u_t * 0.4 + hh(vec2(row, 3.0)) * 5.0)));
        w = mix(w, mix(u_pale, vec3(1.0), 0.35), step(0.93, k) * 0.55 * fade); w = mix(w, u_deep * 0.82, step(k, 0.08) * 0.5 * fade);
        float lap = 5.0 + 2.5 * sin(u_t * 0.9 + (c.x + c.y) * 0.09) + 3.0 * hh(floor(c / 2.0));
        w = mix(w, u_foam, step(dist, lap) * 0.75);
        float fr = pow(1.0 - clamp(normalize(cameraPosition - vW).y, 0.0, 1.0), 4.0); w = mix(w, u_sky, fr * 0.36);
        diffuseColor.rgb = w;`);
  };
  material.addEventListener("dispose", () => u.shore.value.dispose());
  const mesh = new Mesh(new PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2), material);
  mesh.position.set(SIZE / 2, WATER, SIZE / 2);
  mesh.receiveShadow = true;
  const shine = ({ sea: [deep, pale], low, mid }: Light) => {
    u.deep.value.copy(deep);
    u.pale.value.copy(pale);
    u.sky.value.copy(low).lerp(mid, 0.4);
  };
  shine(NOON);
  return {
    mesh, shine,
    shore: distances => { u.shore.value.dispose(); u.shore.value = table(distances, SHORE.cells); },
    tick: t => { u.t.value = t; },
  };
}
