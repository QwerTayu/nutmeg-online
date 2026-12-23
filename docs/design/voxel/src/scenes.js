// 町の物を並べた場面。広場・地面と小物・鐘楼の段階。
import * as THREE from "three";
import { Grid, solidify, hash } from "./grid.js";
import { belfry, board, workshop, tree, cypress, hedge, lamp, sign, flowers, rock, brick } from "./pieces.js";
import { ground, compass } from "./ground.js";
import { crate, barrel, bollard, place } from "./stage.js";

const add = (to, o, x = 0, y = 0, z = 0, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; to.add(o); return o; };
const lights = (to, x, y, z, power = 1) => { const p = new THREE.PointLight("#ffb45e", 0, 110, 1.4); p.position.set(x, y, z); p.userData.power = power; to.add(p); };

function news() {
  const c = document.createElement("canvas"); c.width = 620; c.height = 340;
  const g = c.getContext("2d"), font = (w, s) => `${w} ${s}px "Hiragino Sans","Noto Sans JP",sans-serif`;
  // 石板に白墨。画面のように光らせず、消し跡を残す
  g.fillStyle = "#284d3a"; g.fillRect(0, 0, 620, 340); g.fillStyle = "#23463a";
  for (let i = 0; i < 26; i++) g.fillRect(Math.floor(hash(i, 1) * 56) * 10, Math.floor(hash(i, 2) * 33) * 10, 60 + Math.floor(hash(i, 3) * 12) * 10, 10);
  g.fillStyle = "#f2c14e"; g.font = font(700, 40); g.fillText("速報", 26, 56);
  g.fillStyle = "#7c7b94"; g.fillRect(26, 76, 568, 4);
  g.font = font(600, 32);
  ["港に荷が 3 つ届いた", "工房の新しい品が並んだ", "鐘楼が最後の段まで建った", "灯台の航路を相談中"].forEach((s, i) => { g.fillStyle = i ? "#dfd6c3" : "#f6f0e2"; g.fillText(s, 26, 130 + i * 56); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(62, 34), new THREE.MeshLambertMaterial({ map: t, emissive: "#ffffff", emissiveMap: t, emissiveIntensity: 0.28 }));
  m.position.set(0, 39, 2.1); return m;
}
// 遠くの草と海。塊の模様を 256 ボクセルごとにくり返す 1 枚の面
function flat(to, w, d, kind, x, y, z) {
  const c = document.createElement("canvas"), n = 64, g = c.getContext("2d"); c.width = c.height = n;
  const [base, ...marks] = kind === "sea" ? ["#4d94b8", ["#64a9c8", 26, 5, 1], ["#8fd3e8", 7, 4, 1]] : ["#6fa34e", ["#65994b", 60, 5, 4], ["#7dad52", 60, 4, 3], ["#a8c95e", 16, 1, 1]];
  g.fillStyle = base; g.fillRect(0, 0, n, n);
  marks.forEach(([color, count, a, b], k) => { g.fillStyle = color; for (let i = 0; i < count; i++) { const px = Math.floor(hash(i, k, 51) * n), py = Math.floor(hash(i, k, 52) * n); for (const ox of [0, -n]) for (const oy of [0, -n]) g.fillRect(px + ox, py + oy, a, b); } });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; t.anisotropy = 8; t.repeat.set(w / 256, d / 256);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ map: t }));
  m.receiveShadow = true; add(to, m, x, y, z); m.rotation.x = -Math.PI / 2; return m;
}

const PLAZA = [
  "gggggggggggggggggggggggggggg",
  "gggggggggggggggggggggggggggg",
  "ggggggpppppppppppggggggggggg",
  "gggggppppppppppppppggggggggg",
  "gggggpppppppppppppppgggggggg",
  "gggggppppppppppppppppprrrrgg",
  "gggggpppppppppppppppprrrrrrr",
  "rrrrrpppppppppppppppprrrrrrr",
  "rrrrrpppppppppppppppprrrrrrr",
  "rrrrrppppppppppppppppggggggg",
  "gggggppppppppppppppppggggggg",
  "gggggppppppppppppppppggggggg",
  "ggggggpppppppppppppppggggggg",
  "kkkkkkkkkkkkkkkkkkkkkkkkkkkk",
  "kkkkkkkkkkkkkkkkkkkkkkkkkkkk",
  "wwwwwwwwwwwwwwwwwwwwwwwwwwww",
  "wwwwwwwwwwwwwwwwwwwwwwwwwwww",
];
function plaza() {
  const g = new THREE.Group(), cx = 208, cz = 136, at = (o, x, z, ry, y = 0) => add(g, o, x, y, z, ry);
  add(g, solidify(ground(PLAZA, { rose: compass(cx, cz) })), -cx, 0, -cz);
  at(solidify(belfry(5)), -92, -84);
  const b = at(solidify(board()), 4, -92); b.add(news());
  at(solidify(workshop()), 118, -88);
  const l = solidify(lamp()); at(l, -52, -50); at(l.clone(), 56, -50); at(l.clone(), -112, 60); at(l.clone(), 112, 66);
  at(solidify(sign()), 124, -14, 0.12);
  const t0 = solidify(tree(0)), t1 = solidify(tree(1)), cy = solidify(cypress());
  at(t0, -158, -48, 0, 1); at(t1, -166, 32, 0, 1); at(t0.clone(), 178, 40, 1.57, 1); at(t1.clone(), 196, -58, 3.14, 1);
  at(cy, -140, -104, 0, 1); at(cy.clone(), 54, -128, 1.57, 1); at(cy.clone(), -44, -128, 3.14, 1);
  const h = solidify(hedge(48)); at(h, -196, 66, 0, 1); at(h.clone(), 136, 66, 0, 1); at(h.clone(), -192, -8, 0, 1);
  const f = [solidify(flowers(0)), solidify(flowers(1)), solidify(flowers(3))];
  [[-134, -34, 0], [-142, 46, 1], [146, 46, 2], [172, -24, 0], [-126, -62, 2], [70, -108, 1], [150, 24, 1]].forEach(([x, z, i]) => at(f[i].clone(), x, z, x, 1));
  const s = solidify(rock()); at(s, -178, 0); at(s.clone(), 160, 52, 2, 1);
  place(g, crate(12, "sea:2"), 50, 0, -82, 0.1); place(g, crate(9, "red:2"), 40, 0, -66, -0.3); place(g, barrel(), 176, 0, -52);
  place(g, bollard(), -70, 0, 92); place(g, bollard(), 66, 0, 92); place(g, crate(15, "gold:2"), 86, 0, 80, 0.15); place(g, barrel(), 116, 0, 88);
  // 奥の丘。擁壁の上に住宅街を並べ、霧で薄れさせる
  const wall = new Grid(-240, 0, -6, 239, 34, 6);
  wall.box(-240, 0, -6, 239, 30, 4, "stone:0.75");
  for (let x = -240; x < 240; x++) for (let y = 0; y < 31; y++) { const c = brick("stone", x, y, { w: 16, h: 8, base: 1.5, seed: 4 }); if (c) wall.set(x, y, 5, c); }
  wall.box(-240, 31, -6, 239, 34, 6, (x, y) => `cream:${y === 34 ? 2 : (x + 240) % 20 === 0 ? 0.75 : 1.25}`);
  const w0 = solidify(wall); for (const i of [-1, 0, 1]) at(i ? w0.clone() : w0, i * 480, -146);
  flat(g, 2400, 180, "grass", 0, 32, -236);
  const homes = [
    { roof: "hide", shut: "green", stack: 60, loft: false }, { roof: "slate", shut: "red" }, { roof: "leather", stack: 44, shut: "gold" }, { roof: "red", shut: "slate", loft: false },
  ].map(o => solidify(workshop({ ...o, home: true })));
  // 向き・大きさ・左右を変えて並べる。m = -1 は左右を反転した家
  [[-206, 32, -224, 0, 0, 1, 1], [-84, 32, -256, 1.571, 1, 1, 1.08], [34, 32, -230, 0.06, 2, -1, 0.94], [146, 32, -262, 1.571, 3, 1, 1], [262, 32, -226, -0.05, 1, -1, 1.04], [-152, 61, -382, 0, 3, -1, 1.1], [-22, 61, -400, 1.571, 0, 1, 1.15], [102, 61, -374, 0, 2, 1, 1.05]]
    .forEach(([x, y, z, r, k, m, n]) => add(g, homes[k].clone(), x, y, z, r).scale.set(m * n, n, n));
  [[-134, 32, -200, 1], [-122, 32, -216, 0.78], [90, 32, -196, 0.9], [212, 32, -204, 1.05], [-72, 61, -352, 1], [48, 61, -348, 0.8], [58, 61, -360, 1.1]].forEach(([x, y, z, n]) => add(g, cy.clone(), x, y, z, x).scale.setScalar(n));
  const far = solidify(tree(5)); [[-20, 32, -190, 0.9], [-262, 32, -190, 1], [186, 61, -356, 1.1]].forEach(([x, y, z, n]) => add(g, far.clone(), x, y, z, x).scale.setScalar(n));
  // 2 段目の丘は、草の斜面だけ
  const slope = new THREE.Mesh(new THREE.BoxGeometry(2400, 29, 500), new THREE.MeshLambertMaterial({ color: "#65994b" })); add(g, slope, 0, 46.4, -570); flat(g, 2400, 500, "grass", 0, 61, -570);
  flat(g, 2400, 226, "grass", 0, -1.05, -33);
  const quay = solidify(ground(["k", "k", "w"].map(c => c.repeat(28)))); for (const i of [-2, -1, 1, 2]) add(g, i === -2 ? quay : quay.clone(), -cx + i * 448, 0, 208 - cz);
  flat(g, 2400, 1200, "sea", 0, -7.1, 690);
  lights(g, -52, 47, -44); lights(g, 56, 47, -44); lights(g, -112, 47, 66, 0.7); lights(g, 112, 47, 72, 0.7);
  return g;
}

function parts() {
  const g = new THREE.Group(), slab = rows => solidify(ground(rows)), T = 60;
  const put = (i, j, rows, fill) => { const s = new THREE.Group(); add(s, slab(rows), -24, 0, -24); fill?.(s); add(g, s, (i - 1.5) * T, 0, (j - 0.5) * 66); };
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
  add(g, solidify(ground(Array(6).fill("p".repeat(32)))), -256, 0, -40);
  for (let i = 0; i < 6; i++) add(g, solidify(belfry(i)), (i - 2.5) * 74, 0, 0);
  return g;
}

export const SCENES = {
  plaza: { make: plaza, spin: true, spinMax: 1, fov: 34, el: 0.33, ty: 63, wide: 300, tall: 240, spots: [[-66, 22, 0.55], [-44, 44, 0.3], [42, 46, -0.3], [66, 16, -0.6]], loop: [62, 30, 22], light: 210 },
  parts: { make: parts, spin: true, fov: 26, el: 0.5, ty: 20, wide: 262, tall: 158, spots: [], light: 170 },
  stages: { make: stages, spin: true, fov: 26, el: 0.22, ty: 72, wide: 462, tall: 210, still: true, spots: [[74, 40, 0.1]], light: 300 },
};
