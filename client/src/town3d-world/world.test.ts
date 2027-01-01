import type { TownScreen } from "../town-screen";
import { OUTDOOR, type PaletteName, TOWN, type Workshop, colorHex, withBuildings } from "@nutmeg/shared";
import { type BufferGeometry, CanvasTexture, Color, DirectionalLight, Frustum, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, type Object3D, PerspectiveCamera, PlaneGeometry, Scene, Vector3, type WebGLRenderer } from "three";
import { afterEach, describe, expect, test, vi } from "vitest";
import { NOON, daylight } from "../daylight";
import { EYE_HEIGHT, eyesFov, sharpness } from "../eyes3d/eyes";
import { backdrop } from "../lookout3d/backdrop";
import { scenery } from "../lookout3d/scenery";
import { cameraOffset, worldOf } from "../view3d";
import { NEWS_GLOW, newsFace } from "../voxel/news";
import { BOARD, centerOf } from "./places";
import { SIZE, feetAt } from "./relief";
import { CASTER_LAYER, EYES_LAYER } from "./scatter";
import { type Job, work } from "./shapes";
import { TownWorld, groundwork } from "./world";

// 町の組み立て。Worker の代わりに、頼まれた仕事を queue にため、テストが好きな順に終わらせる。

// 町を丸ごと組み立てるので、込んだ機械では、上限の 5 秒を超える。
vi.setConfig({ testTimeout: 60_000 });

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
  const canvas = new EventTarget();
  const renderer = { domElement: canvas, shadowMap, info: { programs: [] }, compile: (target: Object3D) => { compiled.push(target); } } as unknown as WebGLRenderer;
  const scene = new Scene(), key = new DirectionalLight(), world = new TownWorld(scene, renderer, key);
  const build = (...shops: Workshop[]) => world.sync(withBuildings(TOWN, 0, shops), shops);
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
  return { world, key, canvas, scene, queue, drawn, compiled, shadowMap, build, finishAll, standBehind };
}

const NIGHT = daylight(Date.parse("2026-12-22T00:00+09:00")), DUSK = daylight(Date.parse("2026-12-22T16:20+09:00"));

test("光を替えると、主の光の向きと窓の灯りが替わり、太陽が動いたときだけ影を描き直す", () => {
  const { world, key, shadowMap } = town(), from = () => key.position.clone().sub(key.target.position).normalize();
  expect(from().angleTo(NOON.sun)).toBeCloseTo(0);
  shadowMap.needsUpdate = false;
  world.shine(NOON);
  expect(shadowMap.needsUpdate).toBe(false);
  world.shine(DUSK);
  expect(from().angleTo(DUSK.sun)).toBeCloseTo(0);
  expect(shadowMap.needsUpdate).toBe(true);
  for (const materials of [world["materials"], world["cutMaterials"]]) expect(materials.pane.emissiveIntensity).toBe(DUSK.pane);
  // 影の絵には、低い太陽からでも、町の端まで入る。
  for (const part of [key, key.target]) part.updateMatrixWorld();
  key.shadow.updateMatrices(key);
  for (const x of [0, SIZE]) for (const y of [0, 150]) for (const z of [0, SIZE]) {
    const seen = new Vector3(x, y, z).applyMatrix4(key.shadow.matrix);
    for (const at of seen.toArray()) expect(Math.abs(at - 0.5)).toBeLessThan(0.5001);
  }
});

test("建物の中にいる間に太陽が動いたら、外に出たときに影を描き直す。縁の光は、外に出るまで消したまま", () => {
  const { world, shadowMap } = town();
  world.show(false);
  shadowMap.needsUpdate = false;
  world.shine(NIGHT);
  expect([shadowMap.needsUpdate, world["rim"].intensity]).toEqual([false, 0]);
  world.show(true);
  expect([shadowMap.needsUpdate, world["rim"].intensity]).toEqual([true, NIGHT.rim]);
});

test("太陽が動いたのと同じフレームで中に入ったら、外に出たときに影を描き直す", () => {
  const { world, shadowMap } = town();
  world.show(true);
  shadowMap.needsUpdate = false;
  world.shine(NIGHT);
  world.show(false);
  expect(shadowMap.needsUpdate).toBe(false);
  world.show(true);
  expect(shadowMap.needsUpdate).toBe(true);
});

test("半透明にした建物の窓の灯りも、半透明のまま時刻に合わせて替わる", async () => {
  const { world, scene, build, finishAll, standBehind } = town(), at = centerOf(OUTDOOR.lots.find(({ name }) => name === "酒場")!);
  build();
  await finishAll();
  world.shine(DUSK);
  standBehind(at, 85);
  const faint = () => meshes(scene).filter(({ material }) => material.transparent && material.name === "pane").map(({ material }) => material.emissiveIntensity);
  expect(faint()).toEqual([DUSK.pane]);
  world.shine(NIGHT);
  expect(faint()).toEqual([NIGHT.pane]);
});

test("半透明の間に時刻の光が替わっても、元に戻した看板と掲示板の字は、今の明るさで光る", async () => {
  const { world, scene, build, finishAll, standBehind } = town(), at = centerOf(OUTDOOR.lots.find(({ name }) => name === "工房 4")!);
  world.board.add(newsFace(new CanvasTexture(document.createElement("canvas"))));
  build(shop);
  await finishAll();
  const glows = (name: string) => [...new Set(meshes(scene).filter(({ material }) => material.name === name).map(({ material }) => material.emissiveIntensity))];
  for (const [name, spot, north] of [["sign", at, 70], ["news", BOARD, 40]] as const) {
    world.shine(NOON);
    standBehind(spot, north);
    const faint = meshes(scene).filter(({ material }) => material.name === name && material.transparent);
    expect(faint.length).toBeGreaterThan(0);
    world.shine(NIGHT);
    const lit = glows(name);
    expect(lit).toHaveLength(1);
    standBehind(spot, -100);
    expect(faint.map(({ material }) => [material.transparent, material.emissiveIntensity])).toEqual(faint.map(() => [false, lit[0]]));
  }
});

test("夜は、札と掲示板の字が、光の当たらない裏からでも読める。昼の見え方は変わらない", async () => {
  const { world, scene, build, finishAll } = town();
  world.board.add(newsFace(new CanvasTexture(document.createElement("canvas"))));
  build(shop);
  await finishAll();
  const glows = (name: string) => [...new Set(meshes(scene).filter(({ material }) => material.name === name).map(({ material }) => material.emissiveIntensity))];
  expect([glows("sign"), glows("news")]).toEqual([[0], [NEWS_GLOW]]);
  world.shine(NIGHT);
  const [glow] = glows("sign");
  expect([glows("sign"), glows("news")]).toEqual([[glow], [glow]]);
  // 夜に貼り替えた看板も、同じ明るさで光る。
  build({ ...shop, name: "若葉" });
  expect(glows("sign")).toEqual([glow]);
  // 北を向いた面に届くのは、空と地面の照り返しだけ。字と地の、明るさの比を測る。
  const sky = NIGHT.skyC.clone().add(NIGHT.gnd).multiplyScalar(NIGHT.hemi / 2 / Math.PI), bright = (name: PaletteName) => {
    const { r, g, b } = new Color(colorHex(name));
    return 0.2126 * r * (sky.r + glow!) + 0.7152 * g * (sky.g + glow!) + 0.0722 * b * (sky.b + glow!);
  };
  for (const [ink, board] of [["cream-light", "wood-deep"], ["board-ink", "board-wood"]] as const) {
    const [low, high] = [bright(ink), bright(board)].sort((a, b) => a - b);
    expect((high! + 0.05) / (low! + 0.05), ink).toBeGreaterThan(4);
  }
});

test("鐘楼の扉が開いても通常の建物を重ねて置かない", () => {
  const { world, queue, build } = town();
  build();
  const count = queue.length;
  world.sync(withBuildings(TOWN, 4, []), []);
  expect(queue).toHaveLength(count);
});

// 広場から北を見る。目の前に掲示板があり、酒場と、手前の右の工房 9 は映らない。
function fromPlaza() {
  const feet = new Vector3(23.5 * 23, 0, 24.5 * 23), camera = new PerspectiveCamera(40, 390 / 844, 4, 9000);
  camera.position.set(feet.x, 330, feet.z + 450);
  camera.lookAt(feet);
  camera.updateMatrixWorld();
  return { camera, feet };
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

test("丘に穴が開いたまま建物の中に移ったら、壁の向こうの人を、穴の中にいることにしない", () => {
  const { world } = town(), feet = feetAt(OUTDOOR.id, { x: 20, y: 12 }), camera = new PerspectiveCamera(40, 390 / 844, 4, 9000);
  camera.position.copy(feet).add(cameraOffset(Math.PI, 600));
  camera.lookAt(feet);
  camera.updateMatrixWorld();
  world.frame(camera, feet, 1);
  const wall = new Vector3(feet.x, 20, feet.z - 20);
  expect(world.cutFrom(camera.position, wall)).toBe(true);
  world.show(false);
  expect(world.cutFrom(camera.position, wall)).toBe(false);
});

test("描画がいったん止まって戻ったら、影を描き直す。部屋の中なら、外に出たときにする", async () => {
  const { world, canvas, shadowMap, build, finishAll } = town();
  build();
  await finishAll();
  shadowMap.needsUpdate = false;
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(shadowMap.needsUpdate).toBe(true);
  shadowMap.needsUpdate = false;
  world.show(false);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(shadowMap.needsUpdate).toBe(false);
  world.show(true);
  expect(shadowMap.needsUpdate).toBe(true);
});

test("描画がいったん止まって戻ったら、先に作るシェーダーを 1 回だけ作り直す", async () => {
  const { canvas, compiled, build, finishAll, standBehind } = town(), look = () => standBehind([0, 0], 0);
  build();
  await finishAll();
  look();
  const first = [...compiled];
  expect(first.length).toBeGreaterThan(0);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  look();
  look();
  expect(compiled).toEqual([...first, ...first]);
});

test("初めに何もできなくても、次に町が変わったときに、地面・掲示板・船・小物・町の外を全部頼み直す", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const ready = town();
  ready.build();
  const all = ready.queue.map(({ job }) => JSON.stringify(job)).sort();
  await ready.finishAll();
  const { world, queue, build, finishAll } = town();
  build();
  while (queue.length > 0) {
    for (const { fail } of queue.splice(0)) fail();
    await settled();
  }
  expect(world.paved).toBe(false);
  build();
  expect(queue.map(({ job }) => JSON.stringify(job)).sort()).toEqual(all);
  await finishAll();
  expect(world.paved).toBe(true);
  expect(world.board.children).toHaveLength(ready.world.board.children.length);
  // できた物は、もう頼まない。
  build();
  expect(queue).toHaveLength(0);
});

test("町に入る前に頼んだ地面ができなくても、受け取り手のない失敗にしない", async () => {
  const fails: (() => void)[] = [];
  vi.stubGlobal("Worker", class {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    postMessage({ id }: { id: number }) { fails.push(() => this.onmessage?.({ data: { id, error: "boom" } })); }
  });
  const { carpet, shoreline } = groundwork();
  for (const fail of fails) fail();
  // 受け取り手のない失敗があると、vitest がテストを落とす。
  await settled();
  await expect(carpet).rejects.toThrow("boom");
  await expect(shoreline).rejects.toThrow("boom");
});

test("画面に映る物から先に頼む。頼む物は、どこから見ても同じで、できなかった物の頼み直しも、映る物から先にする", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const view = fromPlaza();
  const shops = [1, 9].map(plot => ({ ...shop, plot })), sorted = town(), plain = town(), names = ({ queue }: typeof plain) => queue.map(({ job }) => JSON.stringify(job));
  plain.build(...shops);
  const look = () => sorted.world.sync(withBuildings(TOWN, 0, shops), shops, view);
  for (let i = 0; i < 2; i++) {
    look();
    const asked = names(sorted), place = (part: string) => asked.findIndex(name => name.includes(part));
    expect(asked.toSorted()).toEqual(names(plain).toSorted());
    // 町の外の丘は、映る物のすぐあと。
    expect(place("board")).toBeLessThan(place("outskirts"));
    for (const hidden of ["tavern", "workshop", "caravel"]) expect(place(hidden), hidden).toBeGreaterThan(place("outskirts"));
    for (const { fail } of sorted.queue.splice(0)) fail();
    await settled();
  }
});

test("画面に映る物が全部置けたら 1 になる。映らない物は待たず、地面は必ず待つ", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { world, queue } = town(), view = fromPlaza(), shops = [1, 9].map(plot => ({ ...shop, plot }));
  expect(world.placed(view)).toBe(0);
  world.showBelfry(0);
  world.sync(withBuildings(TOWN, 0, shops), shops, view);
  expect(world.placed(view)).toBe(0);
  // 頼んだ順に 1 つずつ届く。地面は、初めに頼んである。
  const [carpet, ...rest] = queue.splice(0), seen: number[] = [];
  expect(carpet!.job[0]).toBe("carpet");
  carpet!.finish();
  for (const { finish } of rest) {
    await settled();
    seen.push(world.placed(view));
    if (seen.at(-1) === 1) break;
    finish();
  }
  expect(seen).toEqual(seen.toSorted((a, b) => a - b));
  expect(seen[0]).toBeGreaterThan(0);
  expect(seen[0]).toBeLessThan(0.5);
  expect(seen.at(-1)).toBe(1);
  // 映らない酒場や船は、まだ届いていない。
  expect(rest.slice(seen.length - 1).map(({ job }) => JSON.stringify(job)).filter(name => /tavern|caravel/.test(name))).toHaveLength(2);

  // 映る物を作れなくても待ち続けない。地面を作れなければ、町は見えていない。
  for (const [broken, share] of [["board", 1], ["carpet", 0]] as const) {
    const other = town();
    other.world.sync(withBuildings(TOWN, 0, shops), shops, view);
    for (const { job, finish, fail } of other.queue.splice(0)) JSON.stringify(job).includes(broken) ? fail() : finish();
    await settled();
    expect(other.world.placed(view), broken).toBe(share);
  }
});

test("町を見せ始めるとき、映らない物がまだ届いていなくても、置けた物の影を描き直す", async () => {
  const { world, queue, shadowMap } = town(), view = fromPlaza();
  shadowMap.needsUpdate = false;
  world.showBelfry(0);
  world.sync(withBuildings(TOWN, 0, []), [], view);
  while (world.placed(view) < 1) {
    queue.shift()!.finish();
    await settled();
  }
  expect([world.built, shadowMap.needsUpdate]).toEqual([false, false]);
  world.reveal();
  expect(shadowMap.needsUpdate).toBe(true);
});

test("町を建て終えたと言うのは、頼んだ形が全部届いてから。まだ何も頼んでいないうちは言わない", async () => {
  const { world, queue, build, finishAll } = town();
  await finishAll();
  expect(world.built).toBe(false);
  build(shop);
  for (const { finish } of queue.splice(1)) finish();
  await settled();
  expect(world.built).toBe(false);
  await finishAll();
  expect(world.built).toBe(true);
});

test("形が 1 つもできなくても、毎フレーム材質を作り直さず、何かが建ったときに 1 回だけ作る", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { queue, compiled, build, finishAll, standBehind } = town(), look = () => standBehind([0, 0], 0);
  build();
  while (queue.length > 0) {
    for (const { fail } of queue.splice(0)) fail();
    await settled();
  }
  for (let i = 0; i < 3; i++) look();
  expect(compiled).toHaveLength(0);
  build(shop);
  await finishAll();
  look();
  const once = compiled.length;
  expect(once).toBeGreaterThan(0);
  look();
  expect(compiled).toHaveLength(once);
});

test("広い面の地面と海は、町の物のあとに描く", async () => {
  const { scene, build, finishAll } = town();
  build(shop);
  await finishAll();
  const all = meshes(scene), flat = (mesh: Mesh) => {
    mesh.geometry.computeBoundingBox();
    const { x, y, z } = mesh.geometry.boundingBox!.getSize(new Vector3());
    return y < 0.001 ? x * z : 0;
  };
  // 地面は、丘の上と、その下の 2 枚
  const [sea, low, hill, ...rest] = [...all].sort((a, b) => flat(b) - flat(a));
  expect(hill!.renderOrder).toBe(low!.renderOrder);
  expect(sea!.renderOrder).toBeGreaterThan(low!.renderOrder);
  for (const mesh of rest) expect(mesh.renderOrder).toBeLessThan(low!.renderOrder);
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

test("半透明の工房の看板を貼り替えると、新しい看板も半透明で、前の看板の材質は片付く", async () => {
  const { scene, build, finishAll, standBehind } = town(), at = centerOf(OUTDOOR.lots.find(({ name }) => name === "工房 4")!);
  build(shop);
  await finishAll();
  const sign = () => {
    const [group] = scene.children.flatMap(root => root.children).filter(({ position }) => position.x === at[0] && position.z === at[1]);
    return meshes(group!).find(({ material }) => material.map !== null)!;
  };
  const before = sign(), dispose = vi.spyOn(before.material, "dispose");
  standBehind(at, 70);
  expect(before.material.opacity).toBeCloseTo(0.16);
  build({ ...shop, progress: 1, built: 1 });
  expect(sign()).not.toBe(before);
  expect(sign().material.opacity).toBeCloseTo(0.16);
  expect(dispose).toHaveBeenCalled();
});

test("工房を作っている間に名前が変わったら、できあがったときに新しい名前を貼る", async () => {
  const { drawn, queue, build, finishAll } = town();
  build();
  await finishAll();
  build(shop);
  drawn.length = 0;
  build({ ...shop, name: "若葉" });
  // 前に建っている建設予定地には、工房の名前を貼らない。
  const { workshopSigns } = window as typeof window & Pick<TownScreen, "workshopSigns">;
  expect(workshopSigns()).toEqual([]);
  expect(drawn).toEqual([]);
  expect(queue).toHaveLength(1);
  await finishAll();
  expect(drawn).toEqual(["若葉"]);
  expect(workshopSigns()).toEqual([["若葉", 1]]);
});

test("同じ形の工房を頼み直したら、前に頼んだ方があとから届いても使わない", async () => {
  const { drawn, queue, build, finishAll } = town();
  build();
  await finishAll();
  build(shop);
  const [first] = queue.splice(0);
  build();
  build({ ...shop, name: "若葉" });
  await finishAll();
  expect(drawn.at(-1)).toBe("若葉");
  drawn.length = 0;
  first!.finish();
  await settled();
  expect(drawn).toEqual([]);
});

test("掲示板の後ろに立つと、あとから付けた文字の面も一緒に半透明になる", async () => {
  const { world, build, finishAll, standBehind } = town(), face = new Mesh(new PlaneGeometry(62, 34), new MeshLambertMaterial());
  build();
  await finishAll();
  world.board.add(face);
  standBehind(BOARD, 40);
  expect(meshes(world.board).length).toBeGreaterThan(1);
  for (const { material } of meshes(world.board)) expect(material.opacity).toBeCloseTo(0.16);
});

test("掲示板は、手前の建物の向こうでは隠れ、その建物が半透明の間は見える。自分の屋根や柱では隠れない", async () => {
  const { world, build, finishAll, standBehind } = town(), [x, z] = centerOf(OUTDOOR.lots.find(({ name }) => name === "酒場")!);
  build();
  await finishAll();
  const eye = new Vector3(x, 120, z + 200), behind = new Vector3(x, 20, z - 85);
  expect(world.hidesBoard(eye, behind)).toBe(true);
  expect(world.hidesBoard(eye, new Vector3(x, 20, z + 100))).toBe(false);
  standBehind([x, z], 85);
  expect(world.hidesBoard(eye, behind)).toBe(false);
  // 文字の面の 4 つの角の近くを、南と、南から 45 度ずつ回ったところの、いつもの高さのカメラから見る。
  for (const turn of [-1, 0, 1]) for (const across of [-28, 28]) for (const up of [24, 54]) {
    const from = new Vector3(BOARD[0] + Math.sin((turn * Math.PI) / 4) * 450, 330, BOARD[1] + Math.cos((turn * Math.PI) / 4) * 450);
    expect(world.hidesBoard(from, new Vector3(BOARD[0] + across, up, BOARD[1] + 2.1)), `${turn} ${across} ${up}`).toBe(false);
  }
});

test("作れなかった工房と鐘楼は、次に町が変わったときに頼み直す", async () => {
  const { world, queue, build, finishAll } = town();
  vi.spyOn(console, "error").mockImplementation(() => {});
  build();
  await finishAll();
  build(shop);
  world.showBelfry(3);
  expect(queue).toHaveLength(2);
  for (const { fail } of queue.splice(0)) fail();
  await settled();
  // できない間、毎フレーム頼み直すことはしない。
  world.showBelfry(3);
  expect(queue).toHaveLength(0);
  build(shop);
  world.showBelfry(3);
  expect(queue.map(({ job }) => job[0])).toEqual(["workshop", "shape"]);
  await finishAll();
  expect(world.tower.children).toHaveLength(1);
});

test("先に作っておく半透明の材質は、町の建物の形と文字の絵を持ち続けない", async () => {
  const { scene, compiled, build, finishAll, standBehind } = town();
  build(shop);
  await finishAll();
  standBehind(BOARD, 40);
  const shown = meshes(scene), spare = meshes(compiled[0]!);
  expect(spare.some(({ material }) => material.map !== null)).toBe(true);
  // three.js は、形が持つ属性の種類でもシェーダーを分ける。代わりの形の属性は、町のどれかの形とそろえる。
  const kind = (mesh: Mesh) => Object.entries(mesh.geometry.attributes).map(([name, { itemSize }]) => `${name}:${itemSize}`).sort().join();
  const kinds = new Set(shown.map(kind));
  for (const mesh of spare) {
    const { geometry, material } = mesh;
    expect(kinds).toContain(kind(mesh));
    expect(shown.some(mesh => mesh.geometry === geometry)).toBe(false);
    if (material.map !== null) expect(shown.some(mesh => mesh.material.map === material.map)).toBe(false);
  }
});

describe("港の船", () => {
  const ships = (scene: Scene) => {
    const found: Object3D[] = [];
    scene.traverse(thing => { if (thing.name === "caravel") found.push(thing); });
    return found;
  };
  const casts = (scene: Scene) => meshes(ships(scene)[0]!).map(({ layers }) => layers.isEnabled(CASTER_LAYER));

  test("港を出るときと戻ったときだけ、影を描き直す。走っている間は、船の影を残さない", async () => {
    const { world, scene, shadowMap, build, finishAll } = town();
    build();
    await finishAll();
    const redrawn = (at: { x: number; y: number } | null) => {
      shadowMap.needsUpdate = false;
      world.sail(at);
      return shadowMap.needsUpdate;
    };
    expect(casts(scene)).not.toContain(false);
    expect([null, { x: 8.5, y: 37 }, { x: 8.5, y: 40 }, null, null].map(redrawn)).toEqual([false, true, false, true, false]);
    world.sail({ x: 8.5, y: 45 });
    expect(casts(scene)).not.toContain(true);
    world.sail(null);
    expect(casts(scene)).not.toContain(false);
  });

  test("泊まっている船は、後ろに立つと半透明になる。走っている船は、乗っている自分を隠しても、薄くしない", async () => {
    const { world, scene, build, finishAll, standBehind } = town();
    build();
    await finishAll();
    const opacities = () => new Set(meshes(ships(scene)[0]!).map(({ material }) => Number(material.opacity.toFixed(2))));
    const { x, z } = worldOf({ x: 8.5, y: 36 });
    standBehind([x, z], 30);
    expect(opacities()).toEqual(new Set([0.16]));
    world.sail({ x: 8.5, y: 36.1 });
    standBehind([x, z], 30);
    expect(opacities()).toEqual(new Set([1]));
  });

  test("甲板の上の点は、船と一緒に動く", () => {
    const { world } = town();
    world.sail({ x: 8.5, y: 45 });
    const deck = world.onDeck(10, -15), ship = worldOf({ x: 8.5, y: 45 });
    expect([deck.x - ship.x, deck.y, deck.z - ship.z].map(Math.round)).toEqual([10, 2, -15]);
    world.sail({ x: 8.5, y: 44 });
    expect(world.onDeck(10, -15).z).toBeLessThan(deck.z);
  });

  test("船の形が Worker から届く前に船が出ても、町の船は 1 隻だけで、走っている間の影は出ない", async () => {
    const early = town();
    early.world.sail({ x: 8.5, y: 50 });
    expect(ships(early.scene)).toHaveLength(1);
    early.build();
    await early.finishAll();
    expect(ships(early.scene)).toHaveLength(1);

    const asked = town();
    asked.build();
    asked.world.sail({ x: 8.5, y: 50 });
    await asked.finishAll();
    expect(ships(asked.scene)).toHaveLength(1);
    expect(casts(asked.scene)).not.toContain(true);
  });
});

describe("自分の目線で足す、省いた面", () => {
  test("港の横画面は 99 万三角形まで。ほかの場所でも描画回数と三角形の最大を増やさない", async () => {
    const { world, scene, shadowMap, build, finishAll } = town();
    world.showBelfry(0);
    build({ ...shop, members: 12 }, { ...shop, plot: 8, kind: "TM", members: 7 });
    await finishAll();
    world.fillIn();
    await finishAll();
    expect(world.filledIn).toBe(true);
    const far = backdrop();
    far.add(scenery());
    scene.add(...far.parts);
    expect(shadowMap.autoUpdate).toBe(false);
    shadowMap.needsUpdate = false;

    // check-eyes.ts と同じ入口・画角・順番。町と遠景を数え、住人と影の更新は含めない。
    // [描画回数, 三角形] は変更前の 8 方向の最大。港の横だけ 1,102,382 から下げる。
    for (const [name, x, y, tall, wide] of [
      ["広場", 30, 27, [61, 429566], [83, 650310]],
      ["港", 28, 43, [75, 720790], [101, 990000]],
      ["酒場", 10, 27, [78, 585068], [109, 854954]],
      ["図書館", 36, 23, [61, 563380], [89, 851960]],
    ] as const) for (const [w, h, [calls, triangles]] of [[390, 844, tall], [844, 390, wide]] as const) {
      const camera = new PerspectiveCamera(eyesFov(w / h), w / h, 2, 9000);
      camera.layers.enable(EYES_LAYER);
      camera.position.copy(feetAt(OUTDOOR.id, { x, y }));
      camera.position.y += EYE_HEIGHT;
      far.sky.position.copy(camera.position);
      for (let i = 0; i < 8; i++) {
        camera.lookAt(camera.position.clone().sub(cameraOffset(i * Math.PI / 4, 46, 0.04)));
        camera.updateMatrixWorld();
        world.frame(camera, undefined, 0, sharpness(camera.fov, h));
        scene.updateMatrixWorld(true);
        const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        let draws = 0, faces = 0;
        scene.traverseVisible(o => {
          if (!(o instanceof Mesh) || !o.layers.test(camera.layers) || !o.material.visible || (o.frustumCulled && !frustum.intersectsObject(o))) return;
          const g = o.geometry;
          draws++;
          faces += Math.min(g.drawRange.count, g.index?.count ?? g.getAttribute("position").count) / 3 * (o instanceof InstancedMesh ? o.count : 1);
        });
        const label = `${name} ${w}×${h} ${i * 45}度`;
        expect(draws, label).toBeLessThanOrEqual(calls);
        expect(faces, label).toBeLessThanOrEqual(triangles);
        expect(shadowMap.needsUpdate).toBe(false);
      }
    }
    far.dispose();
  });

  const isRest = ({ job }: Queued) => job[0] === "around" || (job[0] === "shape" ? job[2] === true : job.at(-1) === true && ["workshop", "site"].includes(job[0]));
  const rests = (root: Object3D) => meshes(root).filter(({ layers }) => layers.mask === 1 << EYES_LAYER);
  // 名前の区画に建っている物の、省いた面。
  const restsOf = (world: TownWorld, name: string) => rests(world["slots"].get(name)!.standing!.group);

  test("切り替えるまでは頼まず、切り替えたら、今ある物の分を 1 回だけ頼む。建物・予定地・小物・船・鐘楼のどれにも付く", async () => {
    const { world, scene, queue, build, finishAll } = town();
    world.showBelfry(3);
    build(shop);
    await finishAll();
    expect(rests(scene)).toHaveLength(0);
    expect(world.filledIn).toBe(false);
    const { needsUpdate } = Object.assign(world["renderer"].shadowMap, { needsUpdate: false });
    world.fillIn();
    expect(queue.length).toBeGreaterThan(20);
    expect(queue.every(isRest)).toBe(true);
    expect(new Set(queue.map(({ job }) => JSON.stringify(job))).size).toBeGreaterThan(20);
    expect(world.filledIn).toBe(false);
    await finishAll();
    expect(world.filledIn).toBe(true);
    for (const name of ["酒場", "工房 4", "工房 1"]) expect(restsOf(world, name).length, name).toBeGreaterThan(0);
    for (const group of [world.tower, world["hull"]]) expect(rests(group).length).toBeGreaterThan(0);
    // 影の絵には入れず、描き直しもしない。
    expect(rests(scene).some(({ castShadow }) => castShadow)).toBe(false);
    expect(needsUpdate).toBe(false);
    world.fillIn();
    expect(queue).toHaveLength(0);
    expect(world.filledIn).toBe(true);
  });

  test("省いた面は、遠くの物の分を描かない。小物は、自分の目線の間だけ、その形に替わる", async () => {
    const { world, scene, build, finishAll } = town(), [x, z] = centerOf(OUTDOOR.lots.find(({ name }) => name === "工房 4")!), camera = new PerspectiveCamera(74, 390 / 844, 2, 9000);
    build(shop);
    await finishAll();
    world.fillIn();
    await finishAll();
    const [rest] = restsOf(world, "工房 4"), stand = (away: number, sharp?: number) => {
      camera.position.set(x, 24, z + away);
      camera.lookAt(x, 24, z);
      camera.updateMatrixWorld();
      world.frame(camera, undefined, 0.016, sharp);
    };
    const trees = () => meshes(scene).filter(part => part instanceof InstancedMesh && part.visible && part.layers.mask === 1).length;
    stand(100, 400);
    expect(rest!.visible).toBe(true);
    const gazing = trees();
    stand(900, 400);
    expect(rest!.visible).toBe(false);
    stand(100);
    expect(trees()).not.toBe(gazing);
  });

  test("切り替えたあとに建て替わった工房には、新しい形の分を付け、前の分は片付ける", async () => {
    const { world, queue, build, finishAll } = town();
    build(shop);
    await finishAll();
    world.fillIn();
    await finishAll();
    const old = restsOf(world, "工房 4")[0]!, gone = vi.fn();
    (old.geometry as BufferGeometry).addEventListener("dispose", gone);
    build({ ...shop, stage: 2 });
    await finishAll();
    expect(gone).toHaveBeenCalledOnce();
    expect(old.parent?.parent ?? null).toBeNull();
    expect(restsOf(world, "工房 4")).toHaveLength(1);
    // 頼んだあと、届く前に建て替わったら、前の形の分は使わない。
    build({ ...shop, stage: 3 });
    queue.shift()!.finish();
    await settled();
    const late = queue.shift()!;
    expect(isRest(late)).toBe(true);
    build({ ...shop, stage: 1 });
    queue.shift()!.finish();
    await settled();
    late.finish();
    await finishAll();
    expect(restsOf(world, "工房 4")).toHaveLength(1);
  });

  test("まだ切り替えていない間に建て替わった物の分は、頼まない", async () => {
    const { world, queue, build, finishAll } = town();
    build(shop);
    await finishAll();
    build({ ...shop, stage: 2 });
    await finishAll();
    world.fillIn();
    expect(queue.filter(({ job }) => job[0] === "workshop")).toHaveLength(1);
  });

  test("一部ができなくても、そろったと言い、次に切り替えたときに、できなかった分だけを頼み直す", async () => {
    const { world, queue, build, finishAll } = town();
    vi.spyOn(console, "error").mockImplementation(() => {});
    build();
    await finishAll();
    world.fillIn();
    const broken = queue.splice(0, 2);
    for (const { fail } of broken) fail();
    await finishAll();
    expect(world.filledIn).toBe(true);
    world.fillIn();
    expect(queue.map(({ job }) => JSON.stringify(job)).sort()).toEqual(broken.map(({ job }) => JSON.stringify(job)).sort());
    await finishAll();
    expect(world.filledIn).toBe(true);
  });

  test("半透明の間に届いた省いた面も、元の濃さに戻したときに、元の材質になる。看板の貼り替えとも両立する", async () => {
    const { world, build, finishAll, standBehind } = town(), at = centerOf(OUTDOOR.lots.find(({ name }) => name === "工房 4")!);
    build(shop);
    await finishAll();
    standBehind(at, 70);
    world.fillIn();
    await finishAll();
    build({ ...shop, name: "若葉" });
    standBehind(at, 70, 0.01);
    standBehind(at, -100);
    const [rest] = restsOf(world, "工房 4");
    expect(rest!.material).toBe(world["materials"].solid);
    expect(world["slots"].get("工房 4")!.sign?.parent).toBe(rest!.parent);
  });
});
