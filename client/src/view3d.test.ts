import { describe, expect, test } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { FOCUS_HEIGHT, FOV, TILE_CSS_PX, VOXELS, cameraDistance, cameraOffset, fogRange, tileAtScreen, turnStep, worldOf } from "./view3d";

// 縦持ちのスマホ（390×844 CSS px）で、上の段が 100 px、下の吹き出しの欄が 90 px 隠すときのカメラ。town3d.ts の aim と同じ置き方。
const SCREEN = { width: 390, height: 844 };
function cameraAt(focusTile: { x: number; y: number }, turns: number, covered = { top: 0, bottom: 0 }) {
  const camera = new PerspectiveCamera(FOV, SCREEN.width / SCREEN.height, 4, 9000);
  const focus = worldOf(focusTile, FOCUS_HEIGHT);
  camera.position.copy(focus).add(cameraOffset((turns * Math.PI) / 4, cameraDistance(SCREEN.height)));
  camera.lookAt(focus);
  camera.setViewOffset(SCREEN.width, SCREEN.height, 0, -(covered.top - covered.bottom) / 2, SCREEN.width, SCREEN.height);
  camera.updateMatrixWorld();
  return camera;
}
// 地図の上の点が、画面のどこ（CSS px）に描かれるか。
function onScreen(camera: PerspectiveCamera, point: { x: number; y: number }) {
  const at = worldOf(point).project(camera);
  return { x: ((at.x + 1) / 2) * SCREEN.width, y: ((1 - at.y) / 2) * SCREEN.height };
}

describe("cameraDistance", () => {
  test("注視点の距離で、画面の高さに 844 / 48 マスが映る", () => {
    const distance = cameraDistance(SCREEN.height);
    const tall = 2 * distance * Math.tan((FOV * Math.PI) / 360);
    expect(tall / VOXELS).toBeCloseTo(SCREEN.height / TILE_CSS_PX);
  });

  test("注視点のマスの横幅が、画面で 48 CSS px に見える", () => {
    for (const turns of [0, 1, 2, -3]) {
      const camera = cameraAt({ x: 24, y: 20 }, turns);
      // 注視点を通る、画面に平行な線の上で 1 マス分。地面の上の横の 1 マスは、回すと斜めになるので使わない。
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const focus = worldOf({ x: 24, y: 20 }, FOCUS_HEIGHT);
      const a = focus.clone().project(camera);
      const b = focus.clone().addScaledVector(right, VOXELS).project(camera);
      expect(((b.x - a.x) / 2) * SCREEN.width).toBeCloseTo(TILE_CSS_PX);
    }
  });
});

describe("cameraOffset", () => {
  test("回していなければ南から、90 度回すと西から見下ろす", () => {
    const south = cameraOffset(0, 100);
    expect(south.x).toBeCloseTo(0);
    expect(south.z).toBeGreaterThan(0);
    const west = cameraOffset(Math.PI / 2, 100);
    expect(west.x).toBeLessThan(0);
    expect(west.z).toBeCloseTo(0);
    expect(south.y).toBeCloseTo(west.y);
    expect(south.length()).toBeCloseTo(100);
  });
});

describe("tileAtScreen", () => {
  test.each([0, 1, 2, -2, 5])("画面に描いたマスの真ん中をタップすると、そのマスになる（%i 回回したとき）", (turns) => {
    const camera = cameraAt({ x: 24, y: 20 }, turns, { top: 100, bottom: 90 });
    // 近くのマスと、画面の上の方に小さく描かれる遠くのマス。
    for (const tile of [{ x: 24, y: 20 }, { x: 25, y: 22 }, { x: 22, y: 17 }]) {
      const { x, y } = onScreen(camera, tile);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(SCREEN.width);
      expect(tileAtScreen(camera, (x / SCREEN.width) * 2 - 1, -(y / SCREEN.height) * 2 + 1)).toEqual(tile);
    }
  });

  // 丘のある町で、画面がとても低いと、カメラは丘の高さより下に来る。
  test("カメラが丘より低くても、地面を押せばそのマスになり、空を指したら null になる", () => {
    const hills = { top: 46, at: () => 0 }, camera = cameraAt({ x: 24, y: 20 }, 0);
    camera.position.sub(worldOf({ x: 24, y: 20 })).multiplyScalar(30 / camera.position.y).add(worldOf({ x: 24, y: 20 }));
    camera.lookAt(worldOf({ x: 24, y: 20 }));
    camera.updateMatrixWorld();
    expect(tileAtScreen(camera, 0, 0, hills)).toEqual({ x: 24, y: 20 });
    camera.lookAt(camera.position.clone().add(new Vector3(0, 0.2, -1)));
    camera.updateMatrixWorld();
    expect(tileAtScreen(camera, 0, 0, hills)).toBeNull();
  });

  test("回していなければ、北にある遠くのマスほど画面の上に描かれる", () => {
    const camera = cameraAt({ x: 24, y: 30 }, 0);
    const near = onScreen(camera, { x: 24, y: 30 });
    const far = onScreen(camera, { x: 24, y: 20 });
    expect(far.y).toBeLessThan(near.y);
    expect(far.x).toBeCloseTo(near.x);
    // 遠近が付くので、遠くの 1 マスは小さく見える。
    const nearTile = onScreen(camera, { x: 25, y: 30 }).x - near.x;
    const farTile = onScreen(camera, { x: 25, y: 20 }).x - far.x;
    expect(farTile).toBeLessThan(nearTile * 0.8);
  });

  test("上と下の欄の分だけずらしても、注視点は隠れない範囲の真ん中に描かれる", () => {
    const covered = { top: 100, bottom: 90 };
    const camera = cameraAt({ x: 24, y: 20 }, 0, covered);
    const focus = worldOf({ x: 24, y: 20 }, FOCUS_HEIGHT).project(camera);
    expect(((1 - focus.y) / 2) * SCREEN.height).toBeCloseTo(covered.top + (SCREEN.height - covered.top - covered.bottom) / 2);
  });

  // 見下ろす角度が急なので、画面の中は空にならない。上の外（縦の座標 3）を指す。
  test("空を指したときは null", () => {
    expect(tileAtScreen(cameraAt({ x: 24, y: 20 }, 0), 0, 3)).toBeNull();
  });
});

describe("turnStep", () => {
  const steps = [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => ({ x, y }))).filter(s => s.x || s.y);

  test("回していなければ、向きはそのまま", () => {
    for (const step of steps) expect(turnStep(step, 0)).toEqual(step);
  });

  test("8 回回すと元に戻り、どの向きも 8 方向のどれかになる", () => {
    for (const step of steps) {
      expect(turnStep(step, 8)).toEqual(step);
      expect(turnStep(step, -8)).toEqual(step);
      for (let turns = -7; turns <= 7; turns++) expect(steps).toContainEqual(turnStep(step, turns));
    }
  });

  test.each([0, 1, 2, 3, 4, -1, -2, -3])("地図の 8 方向のうち、画面の上で押した向きにいちばん近く進む向きになる（%i 回回したとき）", (turns) => {
    const camera = cameraAt({ x: 24, y: 24 }, turns);
    const from = onScreen(camera, { x: 24, y: 24 });
    // 地図の向きが、画面の上で押した向きからどれだけ外れて進むか（ラジアン）。見下ろすので、縦の向きは縮んで見える。
    const off = (step: { x: number; y: number }, moved: { x: number; y: number }) => {
      const to = onScreen(camera, { x: 24 + moved.x, y: 24 + moved.y });
      const angle = Math.atan2(to.y - from.y, to.x - from.x) - Math.atan2(step.y, step.x);
      return Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
    };
    for (const step of steps) {
      const best = steps.reduce((a, b) => (off(step, b) < off(step, a) ? b : a));
      expect(turnStep(step, turns)).toEqual(best);
      expect(off(step, best)).toBeLessThan(Math.PI / 8);
    }
  });
});

describe("fogRange", () => {
  const day = { near: 700, far: 5200 };

  test("390×844 の画面では、見本の霧の値のまま", () => {
    const fog = fogRange(cameraDistance(844), day);
    expect(fog.near).toBeCloseTo(700);
    expect(fog.far).toBeCloseTo(5200);
  });

  test("どの高さの画面でも、霧は注視点（自分の足元）より奥から始まる", () => {
    // 霧をカメラの距離に合わせないと、高さが約 1063 CSS px を超えたところで、霧の始まり（700）が注視点より手前になる。
    for (const height of [400, 844, 1080, 1440, 2160]) {
      const distance = cameraDistance(height);
      const fog = fogRange(distance, day);
      expect(fog.near).toBeGreaterThan(distance);
      expect(fog.far).toBeGreaterThan(fog.near);
    }
  });
});
