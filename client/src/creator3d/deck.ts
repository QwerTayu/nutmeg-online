import * as THREE from "three";
import { Grid, hash, solidify as shape, many, mod, q, createMaterials, color, type Placement } from "../voxel/grid";
import { belfry, iron } from "../voxel/pieces";
import { boat, farHouse, farTree, cargo } from "../town3d-world/harbor";
import { sea } from "../town3d-world/sea";
import { dome } from "../lookout3d/backdrop";
import { MORNING } from "../daylight";

// 見本の甲板と段々の丘。遠くの家は町の遠景と同じ形を使う。
export function deckScene(scene: THREE.Scene) {
  const materials = createMaterials();
  const solidify = (grid: Grid) => shape(grid, materials);
  const g = new THREE.Group(),
    ship = new THREE.Group(),
    far = new THREE.Group(),
    put = (to: THREE.Group, o: THREE.Object3D, x: number, y: number, z: number, ry = 0, s = 1) => {
      o.position.set(x, y, z);
      o.rotation.y = ry;
      o.scale.setScalar(s);
      to.add(o);
      return o;
    };
  // 甲板。板の幅 7、継ぎ目をずらす
  const f = new Grid(-90, -3, -44, 89, 0, 60);
  f.box(-90, -3, -44, 89, -1, 60, (x, y, z) => {
    const r = Math.floor((x + 90) / 7),
      e = mod(x + 90, 7),
      c = mod(z + r * 31, 64);
    if (y < -1) return "timber:0.25";
    return e === 0 || c === 0
      ? null
      : (c === 2 || c === 62) && (e === 2 || e === 5)
        ? "timber:0.75"
        : `deck:${q(1.6 + (hash(r, Math.floor((z + r * 31) / 64)) - 0.5) * 1.2 - (e === 3 && mod(z + r * 13, 37) < 9 ? 0.35 : 0))}`;
  });
  put(ship, solidify(f), 0, 0, 0);
  const rail = new Grid(-90, 0, -48, 89, 24, -38);
  rail
    .box(-90, 0, -46, 89, 3, -40, (_, y) => `timber:${y === 3 ? 1.75 : 1}`)
    .box(-90, 19, -47, 89, 22, -39, (x, y) => (mod(x, 60) === 0 ? "timber:0.5" : `timber:${y === 22 ? 2.75 : 1.75}`));
  for (let x = -86; x < 88; x += 10)
    for (let y = 4; y < 19; y++) {
      const w = y < 7 || y > 15 ? 2 : y > 9 && y < 13 ? 1 : 2;
      rail.box(x - w, y, -44, x + w - 1, y, -42, `lime:${y === 11 ? 1.75 : 2.25}`);
    }
  put(ship, solidify(rail), 0, 0, 0);
  const m = new Grid(-60, 0, -36, -40, 190, -16);
  m.box(-54, 0, -32, -45, 190, -23, (x, y, z) =>
    (x === -54 || x === -45) && (z === -32 || z === -23) ? null : mod(y, 40) < 5 ? "rope:1.5" : `timber:${x < -51 ? 2 : 1.4}`,
  ).box(-57, 0, -35, -42, 5, -20, (_, y) => (y === 5 ? "gold:1.5" : "timber:1"));
  put(ship, solidify(m), 0, 0, 0);
  const l = new Grid(0, 0, 0, 14, 30, 14);
  l.box(2, 0, 2, 12, 1, 12, iron)
    .box(3, 2, 3, 11, 13, 11, (x, y, z) => ((x === 3 || x === 11) && (z === 3 || z === 11) ? iron : "glow:1.5"))
    .box(2, 14, 2, 12, 15, 12, "gold:1.5")
    .box(5, 16, 5, 9, 17, 9, iron);
  put(ship, solidify(l), 40, 22, -50);
  put(ship, solidify(cargo(0)), 58, 0, -18, -0.25);
  put(ship, solidify(cargo(1)), -74, 0, -8, 0.5);
  // 索具
  for (const [x, dx] of [
    [-62, 0.18],
    [-49, 0],
    [-36, -0.18],
  ] as const) {
    const s = new Grid(-1, 0, 0, 1, 150, 0);
    s.box(0, 0, 0, 0, 150, 0, (_, y) => (mod(y, 9) === 0 ? "rope:1.5" : "rope:0.5"));
    const o = put(ship, solidify(s), x, 20, -43);
    o.rotation.z = dx;
  }
  g.add(ship);
  // 港。段々の丘に家を並べる
  const steps: [number, number, number, number][] = [],
    homes: Placement[][] = [[], [], [], []],
    trees: Placement[][] = [[], []];
  for (let i = -24; i < 25; i++)
    for (let k = 0; k < 16; k++) {
      const w = 70,
        x = i * w,
        z = -900 - k * w,
        cape = Math.abs(i + 1.5) < 2 ? -2 : 0,
        h = Math.max(0, Math.round(((k + cape - 1) * (9 + 5 * Math.sin(i * 0.45 + 1) + 3 * Math.sin(i * 1.1))) / 8) * 8) + 6;
      steps.push([x, h, z, k]);
      const r = hash(i, k, 3);
      if (k > 0 && k < 9 && r < 0.62 - k * 0.05)
        homes[Math.floor(hash(k, i) * 4)]!.push([x + (hash(i, k, 7) - 0.5) * 20, h, z, 0, 4.6]);
      else if (r > 0.55) trees[r > 0.8 ? 1 : 0]!.push([x + (r - 0.7) * 90, h, z, r * 30, 4 + r * 1.8]);
    }
  const b = new THREE.InstancedMesh(new THREE.BoxGeometry(70, 300, 70), new THREE.MeshLambertMaterial(), steps.length),
    mx = new THREE.Matrix4(),
    tone = ["lime:2", "lime:1", "green:3", "green:2", "green:1"].map(color);
  steps.forEach(([x, h, z, k], i) => {
    b.setMatrixAt(i, mx.makeTranslation(x, h - 150, z));
    b.setColorAt(i, tone[k < 1 ? 0 : 2 + Math.floor(hash(Math.floor(x / 210), k >> 1, 5) * 3)]!);
  });
  b.frustumCulled = false;
  far.add(b);
  ["rose", "ochre", "mist", "lime"].forEach((c, i) => far.add(many(solidify(farHouse(c, i)), homes[i]!)));
  ([0, 1] as const).forEach((k) => far.add(many(solidify(farTree(k)), trees[k]!)));
  put(far, solidify(belfry(5)), -128, 4, -872, 0, 1.15);
  g.add(far);
  const boats = (
    [
      [-150, -330, 1.9, 1],
      [118, -270, 1.2, 1],
      [230, -520, 1.7, 3],
      [-60, -600, 1.4, 0],
    ] as const
  ).map(([x, z, r, k]) => put(g, solidify(boat(k)), x, -33, z, r, 1.3));
  const water = sea();
  water.shine(MORNING);
  put(g, water.mesh, 0, -30, 0);
  const sky = dome();
  sky.shine(MORNING);
  scene.add(sky.sky);
  scene.fog = new THREE.Fog(MORNING.low, 500, 2400);
  const sun = new THREE.DirectionalLight(MORNING.keyC, MORNING.key);
  // 住人の足元だけに影を落とす。港の家や木を影のために描き直さない。
  g.traverse(o => { o.castShadow = false; });
  sun.position.set(-60, 80, 90);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 50, far: 220 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.18;
  scene.add(g, sun, new THREE.HemisphereLight(MORNING.skyC, MORNING.gnd, 2));
  return (t: number) => {
    far.position.y = Math.sin(t * 0.55) * 2.2;
    water.tick(t);
    boats.forEach((o, i) => {
      o.position.y = -33 + Math.sin(t * 0.8 + i * 2) * 1.5;
      o.rotation.z = Math.sin(t * 0.7 + i) * 0.05;
    });
  };
}
