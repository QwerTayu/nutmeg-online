import { PerspectiveCamera, Sphere, Vector3 } from "three";
import { expect, test, vi } from "vitest";
import { Veil, type Veiled } from "./veil";

// 物は、球で代える。視線が球に入るところで当たる。
function ball(center: Vector3, radius: number) {
  const sphere = new Sphere(center, radius);
  const blockedAt = vi.fn((from: Vector3, to: Vector3) => {
    const toward = to.clone().sub(from), length = toward.length(), mid = center.clone().sub(from).dot(toward.normalize());
    const half = radius ** 2 - (center.distanceToSquared(from) - mid ** 2);
    if (half < 0 || sphere.containsPoint(from)) return null;
    const hit = mid - Math.sqrt(half);
    return hit >= 0 && hit <= length ? hit : null;
  });
  return { center, radius, blockedAt, fade: vi.fn() } satisfies Veiled;
}
function look(feet: Vector3): PerspectiveCamera {
  const camera = new PerspectiveCamera(40, 390 / 844, 4, 9000);
  camera.position.copy(feet).add(new Vector3(0, 330, 450));
  camera.lookAt(feet);
  camera.updateMatrixWorld();
  return camera;
}
// 自分の少し手前の、視線の上。
const between = (feet: Vector3) => feet.clone().add(new Vector3(0, 60, 60));

test("カメラも自分も止まっている間は、物を調べ直さない。動いたとき・物が増えたときは調べる", () => {
  const veil = new Veil(), feet = new Vector3(500, 0, 500), camera = look(feet), far = ball(new Vector3(500, 60, 560), 30);
  veil.add(far);
  // 濃さは、止まっている間も変わり終えるまで変わる。
  for (let i = 0; i < 30; i++) veil.update(camera, feet.clone(), 1 / 60);
  expect(veil.opacity(far)).toBeCloseTo(0.16);
  far.blockedAt.mockClear();
  far.fade.mockClear();
  for (let i = 0; i < 30; i++) veil.update(camera, feet.clone(), 1 / 60);
  expect(far.blockedAt).not.toHaveBeenCalled();
  expect(far.fade).not.toHaveBeenCalled();

  const built = ball(between(feet), 30);
  veil.add(built);
  for (let i = 0; i < 30; i++) veil.update(camera, feet.clone(), 1 / 60);
  expect(veil.opacity(built)).toBeCloseTo(0.16);

  // 自分だけが離れた。
  for (let i = 0; i < 30; i++) veil.update(camera, new Vector3(900, 0, 100), 1 / 60);
  expect([far, built].map(thing => veil.opacity(thing))).toEqual([1, 1]);
  // 自分だけが戻り、カメラだけが回った。
  for (let i = 0; i < 30; i++) veil.update(camera, feet.clone(), 1 / 60);
  expect(veil.opacity(built)).toBeCloseTo(0.16);
  camera.position.z -= 900;
  camera.lookAt(feet);
  camera.updateMatrixWorld();
  for (let i = 0; i < 30; i++) veil.update(camera, feet.clone(), 1 / 60);
  expect(veil.opacity(built)).toBe(1);
  // 自分を見せなくてよくなったら、元に戻す。
  camera.position.z += 900;
  camera.lookAt(feet);
  camera.updateMatrixWorld();
  for (let i = 0; i < 30; i++) veil.update(camera, feet.clone(), 1 / 60);
  expect(veil.opacity(built)).toBeCloseTo(0.16);
  for (let i = 0; i < 30; i++) veil.update(camera, undefined, 1 / 60);
  expect(veil.opacity(built)).toBe(1);
});

test("頭と胸の左右の端の、どれか 1 つでも隠す物は、全部半透明にする", () => {
  // 遠い物をまとめて除く計算が、端だけを隠す物を落とさないか。4 つの視線を 1 本ずつ調べた答えと比べる。
  const feet = new Vector3(500, 0, 500), camera = look(feet), across = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0), veil = new Veil();
  const ends = [[26, -6], [26, 6], [13, -6], [13, 6]].map(([up = 0, side = 0]) => across.clone().multiplyScalar(side).add(feet).setY(up));
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const things = Array.from({ length: 4000 }, () => ball(camera.position.clone().lerp(feet, random()).add(new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(80)), 2 + random() * 12));
  const hidden = things.map(({ blockedAt }) => ends.map(end => {
    const hit = blockedAt(camera.position, end);
    return hit !== null && hit < camera.position.distanceTo(end) - 14;
  }));
  for (const thing of things) veil.add(thing);
  veil.update(camera, feet, 1);
  expect(things.map(thing => veil.opacity(thing) < 1)).toEqual(hidden.map(each => each.includes(true)));
  // 1 本だけをさえぎる物と、どれもさえぎらない物が、どちらも十分にある。
  expect(hidden.filter(each => each.filter(Boolean).length === 1).length).toBeGreaterThan(50);
  expect(hidden.filter(each => !each.includes(true)).length).toBeGreaterThan(50);
});
