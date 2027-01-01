import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, type MeshLambertMaterial, Points, PointsMaterial, SRGBColorSpace } from "three";
import type { Light } from "../daylight";
import { color } from "../voxel/grid";
import { LIGHTS } from "./places";
import { SIZE } from "./relief";

// 街灯と扉の灯りの、にじみと、足元の光だまり。点の光源を増やさずに、夕方と夜の明るさを出す。
// 見本（docs/design/voxel/src/air.js の halos）との違い: 光だまりは、地面に重ねる板ではなく、地面の材質に足す光の絵（lightMap）にする。
// 地面の色に光を掛けるので、夜の青い地面でも暖かく見える。壁・住人・海の上に浮かず、描く回数も増えない。

// 灯りの色。窓の灯り（voxel/grid.ts）と同じ。
const TINT = color("glow:0.75");
// にじみの大きさと、いちばん濃いところの濃さ。見本と同じ値。
const HALO = { size: 70, opacity: 0.75 } as const;
// 光だまりの半径（ボクセル）。見本と同じ値。
const POOL = 70;
// 光だまりの真ん中の明るさ。夜に、灯りから 1 マス離れた地面が、灯りのない地面の 2 倍より明るく見える強さ。
const POOL_LIGHT = 8;
// 光の絵の 1 画素の大きさ（ボクセル）。
const CELL = 4;

// 真ん中から縁（1）へ、なめらかに 0 まで下がる濃さ。
const falloff = (r: number): number => Math.max(0, 1 - r) ** 2;

// 町の全体の、光だまりの絵。重なったところは足す。
function pools(): DataTexture {
  const n = Math.ceil(SIZE / CELL), cell = SIZE / n, reach = Math.ceil(POOL / cell), glow = new Float32Array(n * n);
  for (const [x, , z] of LIGHTS) {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let j = Math.max(0, cz - reach); j <= Math.min(n - 1, cz + reach); j++) for (let i = Math.max(0, cx - reach); i <= Math.min(n - 1, cx + reach); i++) {
      glow[j * n + i]! += falloff(Math.hypot((i + 0.5) * cell - x, (j + 0.5) * cell - z) / POOL);
    }
  }
  const pixels = new Uint8Array(n * n * 4).fill(255), tone = new Color();
  // 暗いところの段が目立たないように、画面の色（sRGB）で持つ。
  glow.forEach((g, i) => pixels.set(tone.copy(TINT).multiplyScalar(Math.min(1, g)).convertLinearToSRGB().toArray().map(v => Math.round(v * 255)), i * 4));
  const map = new DataTexture(pixels, n, n);
  map.colorSpace = SRGBColorSpace;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}
// にじみの絵。真ん中ほど濃い丸。
function haze(): DataTexture {
  const n = 64, pixels = new Uint8Array(n * n * 4).fill(255);
  for (let i = 0; i < n * n; i++) pixels[i * 4 + 3] = Math.round(falloff(Math.hypot((i % n) + 0.5 - n / 2, Math.floor(i / n) + 0.5 - n / 2) / (n / 2)) * 255);
  const map = new DataTexture(pixels, n, n);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// halos は町に置き、地面の材質は lit に渡す。灯りの明るさは shine で替える。
export function lamplight() {
  const spots = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(LIGHTS.flat()), 3));
  const halos = new Points(spots, new PointsMaterial({ map: haze(), color: TINT, size: HALO.size, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  halos.frustumCulled = false;
  // 海（world.ts）のあとに重ねる。
  halos.renderOrder = 4;
  const lightMap = pools(), grounds: MeshLambertMaterial[] = [];
  let lamp = 0;
  const shine = (light: Pick<Light, "lamp">) => {
    lamp = light.lamp;
    halos.visible = lamp > 0;
    halos.material.opacity = lamp * HALO.opacity;
    for (const ground of grounds) ground.lightMapIntensity = lamp * POOL_LIGHT;
  };
  const lit = (ground: MeshLambertMaterial): MeshLambertMaterial => {
    grounds.push(ground);
    return Object.assign(ground, { lightMap, lightMapIntensity: lamp * POOL_LIGHT });
  };
  // 確かめるときに読む（world.ts の report）。
  const painted = () => ({ halo: halos.visible ? halos.material.opacity : 0, pool: grounds[0]?.lightMapIntensity ?? 0 });
  return { halos, lit, shine, painted };
}
