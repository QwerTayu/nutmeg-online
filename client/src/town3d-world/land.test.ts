import { OUTDOOR } from "@nutmeg/shared";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { FOCUS_HEIGHT, FOV, TURN, cameraDistance, cameraOffset, tileAtScreen, worldOf } from "../view3d";
import { RELIEF, SIZE, TILES, floorAt, kindAt } from "./relief";
import { OUTSKIRTS, SHORE, WATER, outside, outskirts, shoreline, strips } from "./land";

const TILE = SIZE / TILES;

// スマホ・タブレット・よくあるパソコンの画面
test.each([[390, 844], [820, 1180], [1440, 900], [1920, 1080]])("画面が %i×%i なら、町のどの端に立っても、丘を作った範囲の外は映らない", (width, height) => {
  const camera = new PerspectiveCamera(FOV, width / height, 4, 9000), distance = cameraDistance(height);
  const last = TILES - 1, reach = OUTSKIRTS / TILE;
  for (const tile of [{ x: 0, y: 0 }, { x: last, y: 0 }, { x: 0, y: 28 }, { x: last, y: 43 }, { x: last / 2, y: 0 }]) for (let turn = 0; turn < 8; turn++) {
    const feet = worldOf(tile), focus = feet.setY(floorAt(feet.x, feet.z) + FOCUS_HEIGHT);
    camera.position.copy(focus).add(cameraOffset(turn * TURN, distance));
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    for (const x of [-1, 0, 1]) for (const y of [-1, 1]) {
      const seen = tileAtScreen(camera, x, y, RELIEF);
      expect(seen).not.toBeNull();
      expect(Math.min(seen!.x, seen!.y)).toBeGreaterThanOrEqual(-reach);
      expect(seen!.x).toBeLessThan(TILES + reach);
    }
  }
});

describe("地面", () => {
  test("海と石段でないマスを、その高さに、ちょうど 1 回ずつ敷く", () => {
    const laid = new Uint8Array(TILES * TILES), { hill, low } = strips();
    for (const [x, y, width, level] of [...hill, ...low]) for (let k = 0; k < width; k++) {
      laid[y * TILES + x + k]!++;
      expect(level).toBe(floorAt((x + k + 0.5) * TILE, (y + 0.5) * TILE));
    }
    laid.forEach((n, i) => expect(n, `${i % TILES},${Math.floor(i / TILES)}`).toBe(["sea", "stairs"].includes(kindAt(i % TILES, Math.floor(i / TILES))!) ? 0 : 1));
  });
  test("丘は、町の中と南の海には作らず、町に接するところは町と同じ高さから始まる", () => {
    expect(outside(TILE, TILE)).toBe(false);
    expect(outside(SIZE / 2, SIZE + 200)).toBe(false);
    expect(outside(SIZE / 2, -200)).toBe(true);
    const { blocks } = outskirts(), at = new Vector3();
    let near = 0;
    for (const { position } of blocks) for (let i = 0; i < position.length; i += 3) {
      at.fromArray(position, i);
      const inside = at.x > 0 && at.x < SIZE && at.z > 0 && at.z < SIZE;
      expect(inside).toBe(false);
      if (at.x >= -TILE && at.x <= SIZE + TILE && at.z >= -TILE && at.y !== WATER - 6) { near++; expect([floorAt(at.x, at.z - 1), floorAt(at.x, at.z)]).toContain(at.y); }
    }
    expect(near).toBeGreaterThan(100);
  });
  test("岸からの距離は、陸で 0、沖へ離れるほど大きく、町の外の丘の岸でも測る", () => {
    const table = shoreline(), scale = (SIZE + SHORE.margin * 2) / SHORE.cells;
    const far = (x: number, z: number) => table[Math.floor((z + SHORE.margin) / scale) * SHORE.cells + Math.floor((x + SHORE.margin) / scale)]!;
    expect(far(24 * TILE, 20 * TILE)).toBe(0);
    expect(far(2 * TILE, 48 * TILE)).toBe(255);
    // 丘の南の岸（43 マス目の下の端）の、町の東の外
    const x = SIZE + 5 * TILE;
    expect(far(x, 40 * TILE)).toBe(0);
    expect(far(x, 46 * TILE)).toBeGreaterThan(10);
    expect(far(x, 49 * TILE)).toBeGreaterThan(far(x, 46 * TILE));
  });
});
