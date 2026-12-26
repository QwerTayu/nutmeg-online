import { Box3, Frustum, Matrix4, type PerspectiveCamera, type Vector3 } from "three";
import { VOXELS } from "../view3d";
import { SIZE, floorAt } from "./relief";

// 町の物の形を、Worker に頼む順番。画面に映る物を先に、その中では自分に近い物を先に頼む。
// Worker は頼まれた順に作る（shapes.worker.ts）。映らない酒場を先に頼むと、そのあいだ、目の前の物が出ない。

// 物を置く場所。形ができる前に決めるので、箱（真ん中の x・z と、横・奥行き・高さ）で書く。大きめでよい。
export type Spot = { readonly x: number; readonly z: number; readonly width: number; readonly depth: number; readonly height: number };
// どこから見ているか。feet は自分の足元。
export type View = { readonly camera: PerspectiveCamera; readonly feet: Vector3 };

// 木・街灯・小舟などの小物が入る箱。
export const small = (x: number, z: number): Spot => ({ x, z, width: 2 * VOXELS, depth: 2 * VOXELS, height: 70 });

// 町のどの 2 か所の間よりも長い。映らない物の順は、これだけ後ろにする。映る物と、場所が 1 つもない物の順は、これより小さい。
export const HIDDEN = SIZE * 2;

// 小さいほど先に頼む。置く場所がたくさんあれば、いちばん先になる場所で決める。
// 場所が 1 つもない物（町の外の丘・鴎。どれも軽い）は、映る物のすぐあと。view がなければ、どれも同じ（渡した順のまま）。
export function rankFrom(view: View | undefined): (spots: readonly Spot[]) => number {
  if (view === undefined) return () => 0;
  const { camera, feet } = view, box = new Box3();
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return spots => {
    let best = spots.length === 0 ? HIDDEN - 1 : Infinity;
    for (const { x, z, width, depth, height } of spots) {
      const floor = floorAt(x, z);
      box.min.set(x - width / 2, floor, z - depth / 2);
      box.max.set(x + width / 2, floor + height, z + depth / 2);
      best = Math.min(best, Math.hypot(x - feet.x, z - feet.z) + (frustum.intersectsBox(box) ? 0 : HIDDEN));
    }
    return best;
  };
}
