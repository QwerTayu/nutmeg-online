import { type Point, type Tile, WORLD_SCALE } from "@nutmeg/shared";
import { angleOf, headingToward } from "./heading";
import { type PerspectiveCamera, Raycaster, Vector2, Vector3 } from "three";

// 3D の町の大きさと、カメラの決め方。どれも DOM を使わない計算だけを置く（client/src/town3d.ts が使う）。
// 3D の町の長さの単位はボクセル。地図の 1 マスは VOXELS ボクセル（ADR.md の 2026-12-20 の行）。
// 地図の x は 3D の x、地図の y は 3D の z にそのまま置き、マップの左上の角を 3D の原点にする。上は 3D の y。

export const VOXELS = WORLD_SCALE.voxelsPerTile;
// 目の高さ（足元からのボクセル）。部屋の下面を組み立てる Worker でも使う。
export const EYE_HEIGHT = 24;
// カメラの縦の画角（度）。強めの遠近にする。見本の「町の距離」（docs/design/voxel/src/main.js）と同じ値。
export const FOV = 40;
// 見下ろす角度（ラジアン、水平から）。見本の「町の距離」と同じ値。
export const ELEVATION = 0.62;
// 注視点で、1 マスが画面に何 CSS px で見えるか。見本の「町の距離」と同じ値。
export const TILE_CSS_PX = 48;
// 注視点の高さ（ボクセル）。自分の足元より少し上を見る。見本の「町の距離」と同じ値。
export const FOCUS_HEIGHT = 6;
// 回すボタン 1 回で回す角度。
export const TURN = Math.PI / 4;

// 画面の高さが heightCss（CSS px）のとき、注視点のところで 1 マスが TILE_CSS_PX に見える、カメラから注視点までの距離（ボクセル）。
// 注視点の距離で画面の縦に映る長さは 2 * 距離 * tan(画角 / 2) で、それが heightCss / TILE_CSS_PX マスになる。
export function cameraDistance(heightCss: number, fov = FOV): number {
  return distanceFor(heightCss, TILE_CSS_PX / VOXELS, fov);
}

// 画面の高さが heightCss のとき、注視点のところで 1 ボクセルが voxelCss（CSS px）に見える、カメラから注視点までの距離。
export function distanceFor(heightCss: number, voxelCss: number, fov = FOV): number {
  return heightCss / voxelCss / (2 * Math.tan((fov * Math.PI) / 360));
}

// カメラの置き方。focus（注視点）から見て、yaw と elevation の向きに distance だけ離れたところに置き、focus を向く（cameraOffset）。
export type Pose = { readonly focus: Vector3; readonly yaw: number; readonly elevation: number; readonly distance: number };

// 時刻の光の霧の始まりと終わり（tokens.json の daylight の near・far）は、見本で 390×844 の画面の町の距離
// （注視点までおよそ 556 ボクセル）に合わせて決めた値。
export const FOG_SCREEN_HEIGHT = 844;

// カメラから注視点までが distance のときの、霧の始まりと終わり（ボクセル）。画面が高いほどカメラは遠くなるので、
// 霧もカメラの距離に比例して遠ざける。どの高さの画面でも、霧は画面の同じあたりからかかる。
// 昼は注視点より奥から始まり、朝・夕・夜は少し手前から、自分の所で 5% に満たない濃さでかかる。
export function fogRange(distance: number, fog: { readonly near: number; readonly far: number }): { near: number; far: number } {
  const scale = distance / cameraDistance(FOG_SCREEN_HEIGHT);
  return { near: fog.near * scale, far: fog.far * scale };
}

// 注視点から見た、カメラの位置。yaw が 0 のときは、南（地図の y が大きい側）から北を向いて見下ろす。
// yaw が増えると、カメラは真上から見て時計回りに回る（yaw が 90 度なら、西から東を向く）。
// into を渡すと、新しく作らずに、そこに書いて返す。
export function cameraOffset(yaw: number, distance: number, elevation = ELEVATION, into = new Vector3()): Vector3 {
  const flat = Math.cos(elevation) * distance;
  return into.set(-Math.sin(yaw) * flat, Math.sin(elevation) * distance, Math.cos(yaw) * flat);
}

// 地図の上の点（マスの番号の小数。整数がマスの真ん中）の、3D の位置。高さは y で渡す。
export function worldOf(point: Point, y = 0): Vector3 {
  return new Vector3((point.x + 0.5) * VOXELS, y, (point.y + 0.5) * VOXELS);
}

// 地面の上の 3D の点が、どのマスにあるか。
export function tileAtWorld(x: number, z: number): Tile {
  return { x: Math.floor(x / VOXELS), y: Math.floor(z / VOXELS) };
}

// 地面の高低。top はいちばん高いところ、at は 3D の点 (x, z) の地面の高さ。
export type Relief = { readonly top: number; readonly at: (x: number, z: number) => number };
const FLAT: Relief = { top: 0, at: () => 0 };
// 光線が地面に当たるところを探す刻み（ボクセル）。
const STRIDE = 1;
const caster = new Raycaster();

// 画面の点（-1〜1 の正規化した座標。x は右、y は上が正）から地面へ光線を出し、当たった点を返す。空を指したときは null。
export function groundAtScreen(camera: PerspectiveCamera, ndcX: number, ndcY: number, relief = FLAT): Vector3 | null {
  caster.setFromCamera(new Vector2(ndcX, ndcY), camera);
  const { origin, direction } = caster.ray;
  // 水平か上を向いた光線は、地面に届かない。
  if (direction.y > -1e-3) return null;
  // いちばん高い地面の高さから、光線をたどる。画面がとても低いと、カメラはそれより下に来るので、カメラからたどる。
  const at = origin.clone(), stride = direction.clone().multiplyScalar(STRIDE);
  if (origin.y > relief.top) at.addScaledVector(direction, (relief.top - origin.y) / direction.y);
  while (at.y > relief.at(at.x, at.z)) at.add(stride);
  return at;
}
// 同じ点の、マス。
export function tileAtScreen(camera: PerspectiveCamera, ndcX: number, ndcY: number, relief = FLAT): Tile | null {
  const at = groundAtScreen(camera, ndcX, ndcY, relief);
  return at && tileAtWorld(at.x, at.z);
}

// 画面の上で見た向き（キーとジョイスティックの向き。heading.ts。x は右、y は下が正）を、カメラを turns 回（45 度ずつ）回した分だけ回し、
// 地図の上の向きにする。yaw が 0 なら、そのまま。
export function turnStep(step: Tile, turns: number): Tile {
  return turns % 8 === 0 ? step : headingToward(angleOf(step) + turns * TURN);
}
