import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { ELEVATION, FOV, type Pose, cameraDistance, cameraOffset } from "../view3d";
import { FACE, FACE_VOXELS } from "../voxel/news";
import { boardPose, boardWidth, ease, linesPerPlank, poseBetween } from "./board-pose";

const ASPECT = FACE_VOXELS.width / FACE_VOXELS.height;
// 上の段と下の欄の高さと、左下の「戻る」（左の端から 92 px、下の欄の 10 px 上、高さ 44 px）。
const covered = { top: 54, bottom: 60 };
const back = (height: number) => ({ right: 92, top: height - 114 });
const widthOn = (width: number, height: number) => boardWidth({ width, height }, covered, back(height));

// town3d.ts の aim と同じ置き方のカメラ。
function cameraOf({ focus, yaw, elevation, distance }: Pose, { width, height }: { width: number; height: number }) {
  const camera = new PerspectiveCamera(FOV, width / height, 4, 9000);
  camera.position.copy(focus).add(cameraOffset(yaw, distance, elevation));
  camera.lookAt(focus);
  camera.setViewOffset(width, height, 0, -(covered.top - covered.bottom) / 2, width, height);
  camera.updateMatrixWorld();
  return camera;
}

describe("boardWidth", () => {
  test("縦に持ったスマホでは、画面の幅いっぱい（左右に 4 px ずつ）になる", () => {
    expect(widthOn(390, 844)).toBe(382);
    expect(widthOn(320, 568)).toBe(312);
  });

  test.each([[390, 844], [844, 390], [1024, 768], [1440, 900], [2560, 1080]])("%i×%i の画面で、欄の間に収まり、「戻る」に重ならない", (width, height) => {
    const face = widthOn(width, height), tall = face / ASPECT, middle = (covered.top + height - covered.bottom) / 2;
    expect(face).toBeLessThanOrEqual(width - 8);
    expect(middle - tall / 2).toBeGreaterThanOrEqual(covered.top);
    expect(middle + tall / 2).toBeLessThanOrEqual(height - covered.bottom);
    const button = back(height), left = (width - face) / 2;
    expect(left >= button.right || middle + tall / 2 <= button.top).toBe(true);
  });

  test("欄の間がほとんどなくても、0 や負の幅にはならない", () => {
    expect(boardWidth({ width: 844, height: 120 }, covered, back(120))).toBeGreaterThan(0);
  });
});

test.each([[390, 844], [844, 390]])("%i×%i の画面で、「戻る」を出していなければ、欄の間いっぱいに収める", (width, height) => {
  const face = boardWidth({ width, height }, covered, undefined);
  expect(face).toBeGreaterThanOrEqual(widthOn(width, height));
  expect(face).toBeLessThanOrEqual(width - 8);
  expect(face / ASPECT).toBeLessThanOrEqual(height - covered.top - covered.bottom);
});

describe("boardPose", () => {
  test.each([[390, 844], [844, 390], [1440, 900]])("%i×%i の画面で、面の 4 つの角が、決めた幅の長方形に映る", (width, height) => {
    const center = new Vector3(494.5, 39, 393.1), face = widthOn(width, height), camera = cameraOf(boardPose(center, face, height), { width, height });
    const [a, b, c, d] = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x = 0, y = 0]) => {
      const at = center.clone().add(new Vector3((x * FACE_VOXELS.width) / 2, (y * FACE_VOXELS.height) / 2, 0)).project(camera);
      return { x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height };
    }) as [Point, Point, Point, Point];
    expect(b.x - a.x).toBeCloseTo(face);
    expect(d.x - c.x).toBeCloseTo(face);
    expect(c.x).toBeCloseTo(a.x);
    expect(b.y).toBeCloseTo(a.y);
    expect(d.y).toBeCloseTo(c.y);
    expect((c.y - a.y) * ASPECT).toBeCloseTo(face);
    // 左右の真ん中で、上と下の欄の間の真ん中
    expect((a.x + b.x) / 2).toBeCloseTo(width / 2);
    expect((a.y + c.y) / 2).toBeCloseTo((covered.top + height - covered.bottom) / 2);
  });
});
type Point = { x: number; y: number };

describe("poseBetween", () => {
  const follow = (yaw: number): Pose => ({ focus: new Vector3(471, 6, 494), yaw, elevation: ELEVATION, distance: cameraDistance(844) });
  const front = boardPose(new Vector3(494.5, 39, 393.1), 382, 844);

  test("始まりは人を追う置き方、終わりは掲示板の正面", () => {
    const from = follow(0.5), start = poseBetween(from, front, 0), end = poseBetween(from, front, 1);
    expect(start).toEqual(from);
    expect(end.focus.distanceTo(front.focus)).toBeCloseTo(0);
    expect(end.elevation).toBeCloseTo(0);
    expect(end.distance).toBeCloseTo(front.distance);
  });

  // 回すボタンを同じ向きに押し続けると、yaw は 1 周（2π）を超えて増える。
  test.each([-9, -3, -1, 0, 2, 3, 7, 8, 13])("町を %i 回回していても、近い方へ半周までで正面に着く", (turns) => {
    const from = follow((turns * Math.PI) / 4), end = poseBetween(from, front, 1);
    expect(Math.cos(end.yaw)).toBeCloseTo(1);
    expect(Math.abs(end.yaw - from.yaw)).toBeLessThanOrEqual(Math.PI + 1e-9);
  });

  test("途中でカメラが地面の下に入らない", () => {
    for (let t = 0; t <= 1; t += 0.05) {
      const { focus, yaw, elevation, distance } = poseBetween(follow(3), front, t);
      expect(focus.clone().add(cameraOffset(yaw, distance, elevation)).y).toBeGreaterThan(30);
    }
  });
});

test("ease は 0 から 1 へ、戻らずに進む", () => {
  const steps = Array.from({ length: 21 }, (_, i) => ease(i / 20));
  expect(steps[0]).toBe(0);
  expect(steps.at(-1)).toBe(1);
  steps.slice(1).forEach((now, i) => expect(now).toBeGreaterThan(steps[i]!));
});

describe("linesPerPlank", () => {
  // 1 行の高さ（CSS px）
  const pitch = (face: number) => ((FACE.plank / FACE.width) * face) / linesPerPlank(face);

  test("幅 390 の画面では、板 4 枚に 8 行、1 行 21 px ほど", () => {
    expect(linesPerPlank(382)).toBe(2);
    expect(pitch(382)).toBeCloseTo(21, 0);
  });

  test("どの幅でも 1 行は 17 px より高く、広い画面ほど行が増える", () => {
    for (let face = 312; face <= 2400; face += 8) expect(pitch(face)).toBeGreaterThanOrEqual(17);
    expect(linesPerPlank(120)).toBe(1);
    expect(linesPerPlank(1248)).toBeGreaterThan(linesPerPlank(382));
  });
});
