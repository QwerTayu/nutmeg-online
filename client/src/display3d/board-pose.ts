import type { Vector3 } from "three";
import type { Covered, Size } from "../framing";
import { turnToward } from "../people3d/people";
import { type Pose, distanceFor } from "../view3d";
import { FACE, FACE_VOXELS } from "../voxel/news";

// 広場の掲示板に寄るときの、カメラの置き方と、字の細かさ。どれも DOM を使わない計算だけを置く（close-up.ts と news-board.ts が使う）。

// 文字の面の左右と、上下に空ける幅（CSS px）。左右は、額縁の柱が面の端（2 ボクセルずつ）に重なるので、これより広く木の縁が見える。
const SIDE = 4, ABOVE = 12;
// 欄の間がこれより狭くなっても（横に持ったスマホでキーボードを出したときなど）、面はこの幅より小さくしない。
const NARROWEST = 120;
const ASPECT = FACE_VOXELS.width / FACE_VOXELS.height;

// 寄ったときの、文字の面の幅（CSS px）。上と下の欄の間に、真ん中をそろえて収まるいちばん大きい幅。
// back は、左下の「戻る」のボタンの、右の端と上の端（canvas の左上から）。板がボタンの下に入らないように、
// ボタンの右に収めるか、ボタンの上に収めるかの、大きく見せられる方にする。ボタンを出していなければ undefined で、よけない。
export function boardWidth({ width, height }: Size, { top, bottom }: Covered, back: { readonly right: number; readonly top: number } | undefined): number {
  const middle = (top + height - bottom) / 2;
  const fit = (left: number, lower: number) => Math.min(width - 2 * (left + SIDE), 2 * (lower - ABOVE - middle) * ASPECT);
  const face = back === undefined ? fit(0, height - bottom) : Math.max(fit(back.right, height - bottom), fit(0, back.top));
  return Math.max(NARROWEST, Math.floor(face));
}

// 文字の面を、幅 faceCss（CSS px）で正面から見る置き方。center は面の真ん中。板は南（yaw が 0 のカメラの側）を向いている。
export function boardPose(center: Vector3, faceCss: number, heightCss: number): Pose {
  return { focus: center, yaw: 0, elevation: 0, distance: distanceFor(heightCss, faceCss / FACE_VOXELS.width) };
}

// from から to へ、t（0〜1）だけ進んだ置き方。向きは近い方へ回る。
export function poseBetween(from: Pose, to: Pose, t: number): Pose {
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    focus: from.focus.clone().lerp(to.focus, t),
    yaw: turnToward(from.yaw, to.yaw, t),
    elevation: mix(from.elevation, to.elevation),
    distance: mix(from.distance, to.distance),
  };
}

// 時間の割合（0〜1）を、動き出しと止まりぎわをゆっくりにした割合にする。
export const ease = (t: number): number => t * t * (3 - 2 * t);

// 寄ったときに、板 1 枚に書く行の数。遠くから見るときと同じ板の絵に書き、板の継ぎ目に字を重ねない。
// 幅 390 の画面（面の幅 382）で、1 行 21 px・字 15 px・8 行になる。大きい画面では、字も大きくする。
const PHONE = 382, PITCH = 17;
export function linesPerPlank(faceCss: number): number {
  const plank = (FACE.plank / FACE.width) * faceCss;
  return Math.max(1, Math.floor(plank / (PITCH * Math.sqrt(Math.max(1, faceCss / PHONE)))));
}
