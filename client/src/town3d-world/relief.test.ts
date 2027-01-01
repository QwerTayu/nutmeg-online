import { type MapId, OUTDOOR, type Tile, WORLD_SCALE } from "@nutmeg/shared";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { findPath } from "../path";
import { FOCUS_HEIGHT, FOV, TURN, cameraDistance, cameraOffset, tileAtScreen } from "../view3d";
import { Cutaway, buried } from "./cutaway";
import { hillEdges, stairs } from "./land";
import { roomRelief, HILL, HILL_ROWS, RELIEF, STAIRS, TILES, feetAt, floorAt, kindAt } from "./relief";

const TILE = WORLD_SCALE.voxelsPerTile;
const tiles = Array.from({ length: TILES * TILES }, (_, i): Tile => ({ x: i % TILES, y: Math.floor(i / TILES) }));
// tile に立つ自分を、高さ height の画面（幅はスマホ）で、turns 回回したカメラから見る。
function seenFrom(tile: Tile, turns: number, height = 844): { camera: PerspectiveCamera; feet: Vector3 } {
  const camera = new PerspectiveCamera(FOV, 390 / height, 4, 9000), feet = feetAt(OUTDOOR.id, tile), focus = feet.clone().setY(feet.y + FOCUS_HEIGHT);
  camera.position.copy(focus).add(cameraOffset(turns * TURN, cameraDistance(height)));
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  return { camera, feet };
}

test("鐘楼の左の階段と奥の階段、踊り場で足元を押せる", () => {
  const map = "belfry" as MapId;
  for (const [x, y, h] of [[1, 8, 0], [1, 5, 15], [1, 2, 30], [4, 2, 45], [8, 1, 60]] as const) {
    const feet = feetAt(map, { x, y });
    expect(feet.y).toBe(h);
    const camera = new PerspectiveCamera(FOV, 1, 4, 9000);
    camera.position.copy(feet).add(cameraOffset(0, cameraDistance(844)));
    camera.lookAt(feet);
    camera.updateMatrixWorld();
    expect(tileAtScreen(camera, 0, 0, roomRelief(map))).toEqual({ x, y });
  }
});

describe("円形闘技場", () => {
  const arena = "arena" as MapId;

  test("舞台と客席の境の前後 6 ボクセルで足元が連続して上下する", () => {
    for (const [x, y, dx, dy, high, low] of [[10, 5, 0, 1, 10, 0], [2, 10, 1, 0, 32, 24]] as const) {
      const height = (d: number) => feetAt(arena, { x: x + dx * (0.5 + d / TILE), y: y + dy * (0.5 + d / TILE) }).y;
      expect(height(-6)).toBeCloseTo(high, 10);
      expect(height(6)).toBeCloseTo(low, 10);
      for (let d = -6; d < 6; d++) expect(Math.abs(height(d + 1) - height(d))).toBeLessThan(1);
    }
  });

  test("舞台の上と、手前の面を押すと、どちらも舞台を選ぶ", () => {
    const tile = { x: 10, y: 5 }, stage = feetAt(arena, tile);
    const camera = new PerspectiveCamera(FOV, 1, 4, 9000);
    camera.position.copy(stage).add(new Vector3(0, 100, 200));
    camera.lookAt(stage);
    camera.updateMatrixWorld();
    for (const point of [stage.clone(), stage.clone().add(new Vector3(0, -5, TILE / 2))]) {
      const at = point.project(camera);
      expect(tileAtScreen(camera, at.x, at.y, roomRelief(arena))).toEqual(tile);
    }
  });
});

describe("地面の高さ", () => {
  test("となりのマスへ歩くとき、足元の高さが急に変わるところはない", () => {
    for (const { x, y } of tiles.filter(OUTDOOR.walkable)) for (const next of [{ x: x + 1, y }, { x, y: y + 1 }]) {
      if (!OUTDOOR.walkable(next)) continue;
      for (let i = 0; i < TILE; i++) {
        const [a, b] = [i, i + 1].map(n => feetAt(OUTDOOR.id, { x: x + ((next.x - x) * n) / TILE, y: y + ((next.y - y) * n) / TILE }).y) as [number, number];
        expect(Math.abs(a - b), `${x},${y} → ${next.x},${next.y}`).toBeLessThan(1.5);
      }
    }
  });
  test("石段の坂は、段の角から 2 ボクセルより離れない", () => {
    const steps = stairs();
    for (let z = 0; z < STAIRS.height * TILE; z++) {
      let top = HILL;
      while (!steps.get(5, top, z)) top--;
      expect(Math.abs(floorAt(STAIRS.x * TILE + 5, STAIRS.y * TILE + z) - (top + 1))).toBeLessThanOrEqual(2);
    }
  });
  test("建物の中は、地図の丘と同じ番号のマスでも平ら", () => {
    expect(feetAt(OUTDOOR.id, { x: 3, y: 5 }).y).toBe(HILL);
    expect(feetAt("harbor-office" as typeof OUTDOOR.id, { x: 3, y: 5 }).y).toBe(0);
  });
  test("丘の壁は、丘の縁に切れ目なく立ち、石段の口だけを開ける", () => {
    const walls = hillEdges().flat(), front = walls.filter(([, , z, turn]) => turn === 0 && z > (HILL_ROWS - 1) * TILE + TILE - 2).map(([x]) => Math.floor(x / TILE)).sort((a, b) => a - b);
    expect(front).toEqual(Array.from({ length: TILES }, (_, x) => x).filter(x => x < STAIRS.x || x >= STAIRS.x + STAIRS.width));
    // 残りは、石段の上の端と両わき
    expect(walls.length - front.length).toBe(STAIRS.width + STAIRS.height * 2);
  });
});

describe("高低のある地面で、画面の点をマスにする", () => {
  test.each([0, 1, 2, 4, 7])("描いたマスの真ん中を押すと、そのマスになる（%i 回回したとき）", turns => {
    // 丘の上、石段の途中、下の道
    for (const tile of [{ x: 24, y: 5 }, { x: 26, y: 9 }, { x: 20, y: 14 }]) {
      const { camera, feet } = seenFrom(tile, turns);
      if (buried(camera.position, feet)) continue;
      const at = feet.clone().project(camera);
      expect(tileAtScreen(camera, at.x, at.y, RELIEF)).toEqual(tile);
    }
  });
});

describe("自分を隠す丘に開ける穴", () => {
  // 丘の道（y = 12）は、北から見下ろすと丘の壁の陰になる。
  test.each([[{ x: 20, y: 12 }, 4, true], [{ x: 20, y: 12 }, 0, false], [{ x: 20, y: 18 }, 4, false], [{ x: 20, y: 6 }, 4, false], [{ x: 27, y: 11 }, 6, true], [{ x: 26, y: 10 }, 0, false]])(
    "%o に立って %i 回回したとき、隠れるか: %s", (tile, turns, hidden) => {
      const { camera, feet } = seenFrom(tile, turns);
      expect(buried(camera.position, feet)).toBe(hidden);
    });
  test("カメラより奥にある丘は、自分を隠さない", () => {
    // 画面がとても低いと、カメラは自分のすぐそばまで来て、丘はその後ろになる。
    const { camera, feet } = seenFrom({ x: 20, y: 20 }, 4, 60);
    expect(camera.position.z).toBeGreaterThan(HILL_ROWS * TILE);
    expect(buried(camera.position, feet)).toBe(false);
  });
  test.each([[{ x: 26, y: 10 }, 6, { x: 27, y: 9 }], [{ x: 26, y: 11 }, 3, { x: 26, y: 8 }]])(
    "穴が開いていても、抜けずに残る石段を押すと、そのマスになる（%o、%i 回、%o）", (stand, turns, tile) => {
      const { camera, feet } = seenFrom(stand, turns), cut = new Cutaway(), at = feetAt(OUTDOOR.id, tile).project(camera);
      cut.update(camera, feet, 1);
      expect(cut.open).toBe(true);
      expect(tileAtScreen(camera, at.x, at.y, cut.relief(camera.position))).toEqual(tile);
    });
  test("自分の前の丘だけを抜き、足元の地面・奥の壁・離れたところは残す", () => {
    const { camera, feet } = seenFrom({ x: 20, y: 12 }, 4), cut = new Cutaway(), eye = camera.position;
    const front = new Vector3(feet.x, HILL, HILL_ROWS * TILE - 20);
    expect(cut.gone(eye, front)).toBe(false);
    cut.update(camera, feet, 1);
    expect(cut.gone(eye, front)).toBe(true);
    expect(cut.gone(eye, feet)).toBe(false);
    expect(cut.gone(eye, front.clone().setX(feet.x + 10 * TILE))).toBe(false);
    expect(cut.gone(eye, new Vector3(feet.x, 20, feet.z + 30))).toBe(false);
    // 自分を見せなくてよいときは、閉じる
    cut.update(camera, undefined, 1);
    expect(cut.gone(eye, front)).toBe(false);
  });
});

test("丘の行では、石段のほかから下りられない", () => {
  for (let x = 0; x < TILES; x++) expect(OUTDOOR.walkable({ x, y: HILL_ROWS - 1 }), `${x}`).toBe(kindAt(x, HILL_ROWS - 1) === "stairs");
  const path = findPath(OUTDOOR, { x: 20, y: HILL_ROWS }, { x: 24, y: 6 })!;
  expect(path.filter(({ x, y }) => kindAt(x, y) === "stairs").map(({ y }) => y)).toEqual([11, 10, 9, 8]);
});
