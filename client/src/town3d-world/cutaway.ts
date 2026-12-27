import { type Material, type PerspectiveCamera, Vector3 } from "three";
import { type Relief, tileAtWorld } from "../view3d";
import { HILL, RELIEF, floorAt, kindAt } from "./relief";

// 自分とカメラの間に丘があるとき、丘に丸い穴を開けて、自分とまわりの地面を見せる。
// 建物は 1 つずつ半透明にする（veil.ts）が、丘は町の端から端まで続くので、全部を薄くせず、自分のまわりだけを抜く。
// 穴は、材質に足した計算で、画素を描かないことで開ける。縁は、画素の網目で少しずつ消す。

// 穴の半径。自分のいる距離で測る（ボクセル）。
const RADIUS = 62;
const OPEN_SECONDS = 0.2;
// 自分の、見えていてほしい高さ。足元と、頭。
const PARTS = [1, 26] as const;
// 穴の真ん中の、足元からの高さ。
const MIDDLE = 14;
// 自分より奥の、どこまで抜くか。体の幅の半分。それより奥の壁は残す。
const BEHIND = 8;
// 視線をたどる刻み（ボクセル）。
const STRIDE = 3;

// feet に立つ人が、eye から見て、丘の向こうに隠れているか。
export function buried(eye: Vector3, feet: Vector3): boolean {
  return PARTS.some(up => {
    const at = feet.clone().setY(feet.y + up), stride = eye.clone().sub(at).setLength(STRIDE);
    // 見下ろしていないときは、丘の高さを越えないので、調べない。
    if (stride.y <= 0) return false;
    // カメラより奥は見ない。
    for (let left = eye.distanceTo(at); left > STRIDE && at.y < HILL; left -= STRIDE) if (floorAt(at.add(stride).x, at.z) > at.y) return true;
    return false;
  });
}

export class Cutaway {
  private readonly uniforms = { holeAt: { value: new Vector3() }, holeFloor: { value: 0 }, holeRadius: { value: 0 } };

  // material を使う物に、穴が開くようにする。
  wrap<T extends Material>(material: T): T {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
        .replace("#include <project_vertex>", `#include <project_vertex>
          vec4 place = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            place = instanceMatrix * place;
          #endif
          vPlace = (modelMatrix * place).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec3 vPlace;
          uniform vec3 holeAt;
          uniform float holeFloor;
          uniform float holeRadius;
          #define BEHIND ${BEHIND.toFixed(1)}`)
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
          if (holeRadius > 0.0 && vPlace.y > holeFloor + 0.5) {
            vec3 sight = holeAt - cameraPosition, here = vPlace - cameraPosition;
            float far = length(sight), along = dot(here, sight) / far;
            float past = dot(vPlace.xz - holeAt.xz, normalize(sight.xz));
            float off = length(here - sight * (along / far)) * far / along;
            vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
            float grain = mod(cell.x * 7.0 + cell.y * 5.0 + mod(cell.x, 2.0) * mod(cell.y, 2.0) * 8.0, 16.0) / 16.0;
            if (past < BEHIND && off < holeRadius * (0.8 + 0.2 * grain)) discard;
          }`);
    };
    material.customProgramCacheKey = () => "cutaway";
    return material;
  }

  // カメラを決めたあと、毎フレーム呼ぶ。feet は自分の足元。自分を見せなくてよいときは undefined。
  update(camera: PerspectiveCamera, feet: Vector3 | undefined, seconds: number): void {
    const { holeAt, holeFloor, holeRadius } = this.uniforms;
    const goal = feet !== undefined && buried(camera.position, feet) ? RADIUS : 0, step = (seconds / OPEN_SECONDS) * RADIUS;
    holeRadius.value = goal > holeRadius.value ? Math.min(goal, holeRadius.value + step) : Math.max(goal, holeRadius.value - step);
    if (feet === undefined) return;
    holeAt.value.copy(feet).y += MIDDLE;
    holeFloor.value = feet.y;
  }
  // eye から見た点 at が、開いた穴の中にあって描かれていないか。シェーダーと同じ決まり（縁の網目は、抜けたとみなす）。
  gone(eye: Vector3, at: Vector3): boolean {
    const { holeAt: { value: middle }, holeFloor, holeRadius } = this.uniforms;
    if (holeRadius.value === 0 || at.y <= holeFloor.value + 0.5) return false;
    const sight = middle.clone().sub(eye), here = at.clone().sub(eye), far = sight.length(), along = here.dot(sight) / far;
    const past = ((at.x - middle.x) * sight.x + (at.z - middle.z) * sight.z) / Math.hypot(sight.x, sight.z);
    return past < BEHIND && (here.addScaledVector(sight, -along / far).length() * far) / along < holeRadius.value;
  }
  // eye から見た、町の地面の高低。穴の中では、穴の底の高さにする。石段は穴を開けないので、いつもその高さのまま。
  relief(eye: Vector3): Relief {
    const at = new Vector3();
    return { top: RELIEF.top, at: (x, z) => {
      const y = floorAt(x, z), tile = tileAtWorld(x, z);
      return kindAt(tile.x, tile.y) !== "stairs" && this.gone(eye, at.set(x, y, z)) ? 0 : y;
    } };
  }
  // 穴が開いているか。
  get open(): boolean { return this.uniforms.holeRadius.value > 0; }
}
