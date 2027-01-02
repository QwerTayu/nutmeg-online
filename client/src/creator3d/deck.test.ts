import { Raycaster, Scene, Vector3 } from "three";
import { expect, test } from "vitest";
import { deckScene } from "./deck";

test("港と船が動いても住人の足元には甲板がある", () => {
  const scene = new Scene();
  const tick = deckScene(scene);
  const down = new Raycaster(new Vector3(0, 10, 0), new Vector3(0, -1, 0));
  for (const time of [0, 3]) {
    tick(time);
    scene.updateMatrixWorld();
    expect(down.intersectObjects(scene.children)[0]?.point.y).toBeCloseTo(0);
  }
});
