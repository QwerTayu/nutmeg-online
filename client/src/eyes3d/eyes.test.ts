import { type Motion, OUTDOOR, TOWN, distance, positionAt, walkEndsAt, withBuildings } from "@nutmeg/shared";
import { Matrix4, Vector3 } from "three";
import { expect, test } from "vitest";
import { ELEVATION, FOV, type Pose, VOXELS, cameraOffset } from "../view3d";
import { DOOR_STOP, EYE_HEIGHT, Eyes, PREPARE_LIMIT, eyesFov, eyesTime, fovAt, nearOf, yawFromDoor } from "./eyes";

const feet = new Vector3(460, 5, 300), above: Pose = { focus: feet.clone().setY(11), yaw: 0.7, elevation: ELEVATION, distance: 600 };
const eyeOf = ({ focus, yaw, distance, elevation }: Pose) => focus.clone().add(cameraOffset(yaw, distance, elevation));
const usual = { ready: true, open: true, calm: false };
// 切り替えを終えたところ。
function looking(): Eyes {
  const eyes = new Eyes();
  eyes.press(0);
  for (let i = 0; i < 60; i++) eyes.advance(i * 16, 0.016, usual);
  return eyes;
}

test("目線の間は、自分の足元の 24 上から、yaw の向きを見る。上からの見え方では、置き方を変えない", () => {
  expect(new Eyes().view(above, feet)).toBe(above);
  const eyes = looking(), pose = eyes.view(above, feet), eye = eyeOf(pose);
  expect(eye.distanceTo(new Vector3(feet.x, feet.y + EYE_HEIGHT, feet.z))).toBeCloseTo(0);
  const way = pose.focus.clone().sub(eye).normalize();
  expect(Math.atan2(way.x, -way.z)).toBeCloseTo(above.yaw);
  expect(Math.asin(-way.y)).toBeCloseTo(eyes.pitch);
});

test("移る間は、目の場所がまっすぐ動き、向きが飛ばない", () => {
  const eyes = new Eyes(), up = eyeOf(above), down = feet.clone().setY(feet.y + EYE_HEIGHT);
  eyes.press(0);
  let last = ELEVATION, steps = 0;
  for (let i = 1; eyes.share < 1; i++) {
    eyes.advance(i * 16, 0.016, usual);
    const pose = eyes.view(above, feet);
    expect(eyeOf(pose).distanceTo(up.clone().lerp(down, eyes.share))).toBeCloseTo(0);
    expect(pose.elevation).toBeLessThanOrEqual(last);
    expect(new Matrix4().lookAt(eyeOf(pose), pose.focus, new Vector3(0, 1, 0)).elements.every(Number.isFinite)).toBe(true);
    last = pose.elevation;
    steps++;
  }
  expect(steps * 0.016).toBeCloseTo(0.6, 1);
  expect(eyes.moving).toBe(false);
});

test("初めて切り替えるときは、用意ができるまで斜め上のまま待つ。上限を過ぎたら切り替え、2 回目からは待たない", () => {
  const eyes = new Eyes(), step = (time: number, ready: boolean) => eyes.advance(time, 0.016, { ...usual, ready });
  eyes.press(1000);
  step(1016, false);
  expect([eyes.waiting, eyes.on, eyes.share]).toEqual([true, false, 0]);
  // 待っている間に押しても、やめない。
  eyes.press(1020);
  expect(eyes.wanted).toBe(true);
  step(1000 + PREPARE_LIMIT - 1, false);
  expect(eyes.on).toBe(false);
  step(1000 + PREPARE_LIMIT, false);
  expect([eyes.waiting, eyes.on]).toEqual([false, true]);
  eyes.press(20_000);
  step(20_016, false);
  expect(eyes.on).toBe(false);
  eyes.press(21_000);
  step(21_016, false);
  expect(eyes.on).toBe(true);
});

test("動きを減らす設定と、扉をくぐったときは、移る動きを見せない。使えない所から戻ると、また目線になる", () => {
  const eyes = new Eyes();
  eyes.press(0);
  eyes.advance(16, 0.016, { ...usual, calm: true });
  expect([eyes.share, eyes.moving]).toEqual([1, false]);
  eyes.jump(false);
  expect([eyes.share, eyes.on, eyes.wanted]).toEqual([0, false, true]);
  eyes.jump(true);
  expect([eyes.share, eyes.on]).toEqual([1, true]);
});

test("なぞると、景色をつかんで動かす向きに回る。見上げる・見下ろす角度には限りがある", () => {
  const eyes = looking(), pitch = eyes.pitch;
  expect(eyes.sweep(100, 0)).toBeCloseTo((-32 * Math.PI) / 180);
  expect(eyes.pitch).toBe(pitch);
  eyes.sweep(0, 10_000);
  expect(eyes.pitch).toBe(-0.7);
  eyes.sweep(0, -10_000);
  expect(eyes.pitch).toBe(0.9);
});

test("画角は縦長の画面ほど広く、近い面は目線の間だけ近くする", () => {
  expect(eyesFov(390 / 844)).toBeCloseTo(74, 0);
  expect(eyesFov(1280 / 800)).toBeCloseTo(58.04);
  expect([fovAt(0.46, 0), fovAt(0.46, 1)]).toEqual([FOV, 74]);
  expect([nearOf(0), nearOf(0.01), nearOf(1)]).toEqual([4, 2, 2]);
});

test("どの扉でも、くぐった先では、すぐ後ろが扉になる向きを向く", () => {
  const town = withBuildings(TOWN, 4, []);
  let doors = 0;
  for (const from of town.maps.values()) for (const { to } of from.doors) {
    if (to.map === "belfry-top") continue;
    const map = town.maps.get(to.map)!, yaw = yawFromDoor(map, from.id, to.tile);
    expect(yaw, `${from.id} から ${to.map}`).toBeDefined();
    const behind = { x: Math.round(to.tile.x - Math.sin(yaw!)), y: Math.round(to.tile.y + Math.cos(yaw!)) };
    expect(map.doors.some(({ tile, to: { map: back } }) => back === from.id && tile.x === behind.x && tile.y === behind.y)).toBe(true);
    doors++;
  }
  expect(doors).toBeGreaterThan(10);
  expect(yawFromDoor(OUTDOOR, "nowhere" as never, { x: 20, y: 20 })).toBeUndefined();
});

test("扉へ歩くときだけ、扉の真ん中のすぐ手前で目を止める", () => {
  const { tile } = OUTDOOR.doors[0]!, from = { x: tile.x, y: tile.y + 3 };
  const walk = (to: typeof tile): Motion => ({ path: [from, to], startedAt: 1000, speed: 4 });
  const toDoor = walk(tile), end = walkEndsAt(toDoor);
  expect(eyesTime(OUTDOOR, toDoor, 1200)).toBe(1200);
  expect(distance(positionAt(toDoor, eyesTime(OUTDOOR, toDoor, end - 1)), tile) * VOXELS).toBeCloseTo(DOOR_STOP);
  const beside = walk({ x: tile.x, y: tile.y + 1 });
  expect(eyesTime(OUTDOOR, beside, walkEndsAt(beside))).toBe(walkEndsAt(beside));
});
