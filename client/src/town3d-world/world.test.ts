import { OUTDOOR, TOWN, type Workshop, withWorkshops } from "@nutmeg/shared";
import { DirectionalLight, Mesh, MeshLambertMaterial, type Object3D, PerspectiveCamera, Scene, Vector3, type WebGLRenderer } from "three";
import { afterEach, expect, test, vi } from "vitest";
import { BOARD, centerOf } from "./places";
import { type Job, work } from "./shapes";
import { TownWorld } from "./world";

// 町の組み立て。Worker の代わりに、頼まれた仕事を queue にため、テストが好きな順に終わらせる。

type Queued = { readonly job: Job; readonly finish: () => void; readonly fail: () => void };

const settled = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function town() {
  const queue: Queued[] = [], drawn: string[] = [];
  vi.stubGlobal("window", {});
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = { width: 0, height: 0 };
      return Object.assign(canvas, { getContext: () => ({ canvas, fillRect: () => {}, fillText: (text: string) => { drawn.push(text); } }) });
    },
  });
  vi.stubGlobal("Worker", class {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage({ id, job }: { id: number; job: Job }) {
      queue.push({ job, finish: () => this.onmessage?.({ data: { id, result: work(job) } }), fail: () => this.onmessage?.({ data: { id, error: "boom" } }) });
    }
  });
  const compiled: Object3D[] = [], shadowMap = { enabled: false, autoUpdate: true, needsUpdate: false };
  const renderer = { shadowMap, info: { programs: [] }, compile: (target: Object3D) => { compiled.push(target); } } as unknown as WebGLRenderer;
  const scene = new Scene(), world = new TownWorld(scene, renderer, new DirectionalLight());
  const build = (...shops: Workshop[]) => world.sync(withWorkshops(TOWN, shops), shops);
  // 残りの仕事を、頼まれた順に全部終わらせる。
  const finishAll = async () => {
    while (queue.length > 0) {
      for (const { finish } of queue.splice(0)) finish();
      await settled();
    }
  };
  // (x, z) の物の北に立ち、南から見る。物は自分とカメラの間に来る。
  const standBehind = ([x, z]: readonly [number, number], north: number, seconds = 1) => {
    const camera = new PerspectiveCamera(40, 1, 4, 9000), feet = new Vector3(x, 0, z - north);
    camera.position.set(x, 120, z + 200);
    camera.lookAt(feet);
    camera.updateMatrixWorld();
    scene.updateMatrixWorld(true);
    world.frame(camera, feet, seconds);
  };
  return { world, scene, queue, drawn, compiled, shadowMap, build, finishAll, standBehind };
}

const shop: Workshop = { plot: 4, name: "青葉", kind: "PJ", color: "#2f8f83", members: 5, stage: 1, progress: 0, built: 0 };
const meshes = (root: Object3D) => {
  const found: Mesh<never, MeshLambertMaterial>[] = [];
  root.traverse(part => { if (part instanceof Mesh) found.push(part as never); });
  return found;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("部屋の中にいる間に町ができあがっても、外に出たときに影を描き直す", async () => {
  const { world, shadowMap, build, finishAll } = town();
  shadowMap.needsUpdate = false;
  world.show(false);
  build();
  await finishAll();
  // 町を隠している間に描くと、影のない絵になる。
  expect(shadowMap.needsUpdate).toBe(false);
  world.show(true);
  expect(shadowMap.needsUpdate).toBe(true);
  // 町が変わっていなければ、出入りするだけでは描き直さない。
  shadowMap.needsUpdate = false;
  world.show(false);
  world.show(true);
  expect(shadowMap.needsUpdate).toBe(false);
});
