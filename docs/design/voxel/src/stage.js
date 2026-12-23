// 見本を置く舞台（船着場）。キャラクターと同じ密度のボクセルで組む。
import * as THREE from "three";
import { Vox } from "./vox.js";
import { mesh, material } from "./rig.js";
import { RAMPS } from "./palette.js";

const color = name => { const [m, l] = name.split(":"); return new THREE.Color(RAMPS[m][l]); };
export const place = (scene, vox, x, y, z, ry = 0) => {
  const m = new THREE.Mesh(mesh(vox, color), material);
  m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true;
  scene.add(m); return m;
};
const put = place;

function deck() {
  // 板は幅 6。継ぎ目をずらし、隙間は 1 マス下げる。128×72 の 1 枚を、上下左右につながる形にして並べる。
  const v = new Vox(), joints = [[40, 88], [24, 64, 112], [8, 56, 100], [32, 80, 120]], tone = [1, 2, 1, 3, 2, 1, 2, 1, 3, 1, 2];
  for (let z = 0; z < 72; z++) for (let x = 0; x < 128; x++) {
    const row = Math.floor(z / 6), g = z % 6, cuts = joints[row % 4], seg = cuts.filter(c => c <= x).length % cuts.length;
    if (g === 5 || cuts.includes(x)) { v.set(x, -2, z, "deck:0"); continue; }
    const t = tone[(row * 5 + seg * 4) % tone.length], near = cuts.some(c => Math.abs(c - x) === 2);
    const grain = g === 2 && (x + row * 13) % 41 < 11;
    v.set(x, -1, z, `deck:${near && (g === 1 || g === 3) ? 0 : grain ? Math.max(1, t - 1) : t}`);
  }
  return v;
}
export function crate(n, lid) {
  return new Vox().box(0, 0, 0, n, n, n, (x, y, z) => {
    const e = [x, y, z].filter(a => a <= 1 || a >= n - 1).length;
    return e >= 2 ? `leather:${y === n ? 3 : 2}` : y >= n - 1 ? (x % 4 === 3 ? "leather:0" : "leather:2") : null;
  }).box(1, 1, 1, n - 1, n - 1, n - 1, (x, y, z) => (y % 4 === 3 ? "leather:0" : "leather:1")).box(3, 5, n, 6, 8, n, lid);
}
export function barrel() {
  const v = new Vox();
  for (let y = 0; y < 16; y++) {
    const r = y < 2 || y > 13 ? 5 : 6;
    for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) {
      if (Math.abs(x) + Math.abs(z) > r + 3) continue;
      v.set(x, y, z, y === 3 || y === 12 ? "steel:0" : y === 15 && Math.abs(x) + Math.abs(z) < 7 ? "leather:1" : `leather:${(x + z + 20) % 4 === 0 ? 0 : y > 12 ? 2 : 1}`);
    }
  }
  return v;
}
function lamp() {
  const v = new Vox().box(-2, 0, -2, 1, 2, 1, "slate:1").box(-1, 3, -1, 0, 44, 0, (x, y) => (y % 9 === 0 ? "slate:3" : "slate:1"));
  v.box(-1, 45, -1, 8, 46, 0, "slate:2").box(1, 42, -1, 2, 44, 0, "slate:1").box(6, 43, -1, 7, 44, 0, "slate:1");
  v.box(4, 42, -3, 9, 42, 2, "slate:2").box(5, 43, -2, 8, 43, 1, "slate:1").box(4, 34, -3, 9, 34, 2, "slate:1");
  for (const x of [4, 9]) for (const z of [-3, 2]) v.box(x, 35, z, x, 41, z, "slate:1");
  return v;
}
export function bollard() {
  const v = new Vox().box(-3, 0, -3, 2, 6, 2, "slate:1").box(-4, 7, -4, 3, 9, 3, (x, y) => `slate:${y === 9 ? 3 : 2}`);
  v.shell(-4, 2, -4, 3, 4, 3, (x, y, z) => `rope:${(x + z + y) & 1 ? 1 : 2}`).box(3, 0, 3, 3, 2, 4, "rope:1").box(4, 0, 0, 9, 0, 1, "rope:1").box(3, 0, 0, 4, 1, 4, "rope:1").box(8, 0, 2, 9, 0, 9, "rope:2");
  return v;
}

// 対岸の港町。霧で薄れる遠景なので、1 マスを 3 倍にして形だけ見せる。
function town(scene) {
  const house = (w, h, wall, roof, tower) => {
    const v = new Vox().box(0, 0, 0, w, h, 6, (x, y) => (y % 5 === 3 && x % 4 === 2 && y > 2 ? "navy:2" : wall));
    if (tower) { v.box(-1, h + 1, -1, w + 1, h + 1, 7, roof); for (let i = 0; i <= w / 2; i++) v.box(i, h + 2 + i * 2, i, w - i, h + 3 + i * 2, 6 - i, roof); }
    else for (let i = 0; i < 4; i++) v.box(-1, h + 1 + i, i - 1, w + 1, h + 1 + i, 7 - i, roof);
    return v;
  };
  const list = [[-330, 14, 9, "cream:2", "red:2"], [-262, 10, 14, "rope:1", "red:1"], [-212, 16, 8, "cream:3", "red:2"], [-138, 6, 25, "cream:2", "sea:1", 1], [-104, 12, 11, "rope:1", "red:2"],
    [-44, 15, 8, "cream:2", "red:1"], [26, 10, 13, "cream:3", "red:2"], [76, 14, 9, "rope:1", "red:1"], [142, 11, 15, "cream:2", "red:2"], [196, 16, 8, "rope:1", "red:2"], [272, 12, 12, "cream:3", "red:1"]];
  list.forEach(([x, w, h, a, b, t], i) => { const m = put(scene, house(w, h, a, b, t), x * 0.86, -14, -350 - (i % 3) * 12); m.scale.setScalar(3); m.castShadow = false; });
  const quay = put(scene, new Vox().box(0, 0, 0, 190, 3, 1, (x, y) => (y === 3 ? "slate:3" : "slate:2")), -290, -16, -326); quay.scale.setScalar(3); quay.castShadow = false;
}

// 住人を並べる船着場
export function dock() {
  const scene = new THREE.Group();
  const plank = put(scene, deck(), -64, 0, -40);
  for (let i = -2; i <= 2; i++) for (let j = 0; j < 3; j++) if (i || j) { const c = plank.clone(); c.position.set(-64 + i * 128, 0, -40 + j * 72); scene.add(c); }
  put(scene, crate(17, "red:2"), -66, 0, -36, 0.06);
  put(scene, crate(13, "sea:2"), -64, 18, -35, -0.18);
  put(scene, crate(13, "gold:2"), -44, 0, -30, 0.22);
  put(scene, barrel(), 56, 0, -26); put(scene, barrel(), 69, 0, -18, 0.5);
  put(scene, bollard(), -70, 0, 22);
  put(scene, lamp(), -7, 0, -36);
  town(scene);
  const flame = new THREE.Mesh(new THREE.BoxGeometry(4, 6, 4), new THREE.MeshBasicMaterial({ color: "#ffd98a" }));
  flame.position.set(0, 38.5, -36); scene.add(flame);
  const bulb = new THREE.PointLight("#ffb45e", 0, 130, 1.4);
  bulb.position.set(0, 35, -28); bulb.userData.power = 1; scene.add(bulb);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshLambertMaterial({ color: "#4d94b8" }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -14; scene.add(sea);
  return scene;
}

// 光と空。どの場面でも同じものを使う
export function sky(scene) {
  const hemi = new THREE.HemisphereLight("#bcd6ff", "#6a4a4a", 1);
  const key = new THREE.DirectionalLight("#ffe2b0", 1);
  key.position.set(-70, 78, 95); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 3; key.shadow.normalBias = 0.35; key.shadow.bias = -0.0004;
  Object.assign(key.shadow.camera, { left: -95, right: 95, top: 80, bottom: -80, near: 10, far: 300 });
  const rim = new THREE.DirectionalLight("#7fc4ff", 1); rim.position.set(60, 40, -80);
  scene.add(hemi, key, rim);
  const looks = {
    day: { bg: "#8fc3d6", hemi: 2.15, sky: "#cfe4ff", gnd: "#8a6a5c", key: 2.9, keyC: "#ffe9c4", rim: 0.7, bulb: 0 },
    dusk: { bg: "#2a3350", hemi: 1.25, sky: "#8ea2e6", gnd: "#4d3a4a", key: 1.75, keyC: "#ffb27a", rim: 1.5, bulb: 900 },
  };
  let l = looks.day;
  const set = k => {
    l = looks[k];
    scene.background = new THREE.Color(l.bg); scene.fog = new THREE.Fog(l.bg, 210, 620);
    hemi.color.set(l.sky); hemi.groundColor.set(l.gnd); hemi.intensity = l.hemi;
    key.intensity = l.key; key.color.set(l.keyC); rim.intensity = l.rim;
    scene.traverse(o => { if (o.userData.power) o.intensity = l.bulb * o.userData.power; });
  };
  // 霧は見る人からの距離でなく、舞台から奥への距離で決める
  const haze = d => { scene.fog.near = d + 40; scene.fog.far = d + 620; };
  // 影を落とす範囲を、場面の広さに合わせる
  const reach = r => {
    Object.assign(key.shadow.camera, { left: -r, right: r, top: r * 0.85, bottom: -r * 0.85, near: 10, far: r * 5 });
    key.position.set(-70, 78, 95).normalize().multiplyScalar(r * 2.2); key.shadow.normalBias = 0.35 * Math.max(1, r / 95); key.shadow.camera.updateProjectionMatrix();
  };
  return { set, haze, reach };
}
