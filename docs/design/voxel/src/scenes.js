// 部品を並べた場面。地面と小物・鐘楼の段階・工房の段。
import * as THREE from "three";
import { Grid, solidify, hash } from "./grid.js";
import { belfry, tree, hedge, lamp, sign, flowers, rock, brick } from "./pieces.js";
import { ground } from "./ground.js";
import { workshop } from "./buildings.js";
import { crate, barrel, bollard, place } from "./stage.js";

const add = (to, o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; to.add(o); return o; };
const lights = (to, x, y, z, power = 1) => { const p = new THREE.PointLight("#ffb45e", 0, 110, 1.4); p.position.set(x, y, z); p.userData.power = power; to.add(p); };

function parts() {
  const g = new THREE.Group(), slab = rows => solidify(ground(rows)), T = 84;
  const put = (i, j, rows, fill) => { const s = new THREE.Group(); add(s, slab(rows), -34.5, 0, -34.5); fill?.(s); add(g, s, (i - 1.5) * T, 0, (j - 0.5) * 88); };
  const three = c => [c.repeat(3), c.repeat(3), c.repeat(3)];
  put(0, 0, three("g"), s => { add(s, solidify(tree(0)), -4, 1, -4); add(s, solidify(flowers(0)), 12, 1, 14); });
  put(1, 0, three("p"), s => add(s, solidify(lamp()), 0, 0, -6));
  put(2, 0, ["rrr", "rrr", "grr"], s => { add(s, solidify(sign()), 4, 0, -6, 0.15); });
  put(3, 0, three("f"), s => {
    const w = new Grid(-24, 0, -4, 23, 40, 3);
    w.box(-24, 0, -4, 23, 36, 0, "slate:0.25");
    for (let x = -24; x < 24; x++) for (let y = 0; y < 37; y++) { const c = y < 7 ? `timber:${y === 6 ? 2.5 : (x + 24) % 12 === 0 ? 0.75 : 1.5}` : brick("slate", x, y, { w: 13, h: 6, base: 1.75, seed: 6 }); if (c) w.set(x, y, y < 7 ? 2 : 1, c); if (y < 7) w.set(x, y, 1, "timber:1"); }
    w.box(-24, 37, -4, 23, 39, 2, (x, y) => `slate:${y === 39 ? 3 : 1.75}`);
    add(s, solidify(w), 0, 0, -20); place(s, crate(13, "sea:2"), 4, 0, -12, 0.15); place(s, barrel(), -14, 0, -6);
  });
  put(0, 1, ["www", "kkk", "kkk"].reverse(), s => place(s, bollard(), -6, 0, -4));
  put(1, 1, ["sss", "sss", "ssg"], s => add(s, solidify(rock()), -4, 0, -4));
  put(2, 1, three("h"), s => {
    const p = new Grid(-22, 0, -22, 22, 14, 22);
    for (const x of [-21, 19]) for (const z of [-21, 19]) p.box(x, 0, z, x + 1, 11, z + 1, (_, y) => `timber:${y > 9 ? 3 : 2}`);
    for (let i = -19; i < 19; i++) { const y = 8 - Math.round(2 * (1 - (i / 19) ** 2)); for (const e of [-20, 20]) p.set(i, y, e, `rope:${i & 2 ? 2 : 1}`).set(e, y, i, "rope:1"); }
    add(s, solidify(p));
  });
  put(3, 1, three("g"), s => { add(s, solidify(hedge(48)), -24, 1, -12); add(s, solidify(flowers(1)), -10, 1, 8); add(s, solidify(flowers(3)), 11, 1, 6); });
  lights(g, -T / 2, 47, -30, 0.6);
  return g;
}

function stages() {
  const g = new THREE.Group();
  add(g, solidify(ground(Array(6).fill("p".repeat(22)))), -253, 0, -58);
  for (let i = 0; i < 6; i++) add(g, solidify(belfry(i)), (i - 2.5) * 74, 0, 0);
  return g;
}

// 店（PJ）は 1〜3 段、作業小屋（TM）は 1 段だけ
function shops() {
  const g = new THREE.Group(); add(g, solidify(ground(Array(6).fill("p".repeat(22)))), -253, 0, -70);
  [["shop", 1, "sea", "ochre"], ["shop", 2, "red", "mist"], ["shop", 3, "plum", "rose"], ["shed", 1, "green", "ochre"]].forEach(([kind, level, roof, mat], i) => add(g, solidify(workshop({ kind, level, roof, mat, seed: i + 3 })), (i - 1.5) * 122, 0, -10));
  return g;
}

export const SCENES = {
  parts: { make: parts, spin: true, fov: 26, el: 0.5, ty: 20, wide: 350, tall: 215, spots: [], light: 220 },
  stages: { make: stages, spin: true, fov: 26, el: 0.22, ty: 72, wide: 462, tall: 210, still: true, spots: [[74, 40, 0.1]], light: 300 },
  shops: { make: shops, spin: true, fov: 26, el: 0.3, ty: 46, wide: 500, tall: 170, still: true, spots: [[62, 46, 0.1]], light: 300 },
};
