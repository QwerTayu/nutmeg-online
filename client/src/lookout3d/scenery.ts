import { type BufferGeometry, Mesh } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { matrixOf } from "../town3d-world/scatter";
import { type Placement, Grid, createMaterials, hash, q, solidify } from "../voxel/grid";
import { HOUSES, TREES, TOWER } from "../town3d-world/places";
import { farTree, farHouse } from "../town3d-world/harbor";
import { CELL, hillHeight, OUTSKIRTS, outskirts } from "../town3d-world/land";
import { EYE } from "./turn";

const materials = createMaterials();
type Far = readonly [grid: Grid, bearing: number, distance: number, y: number, scale: number, turn?: number];
// 遠くの物を、方角と距離で置き、材質 1 つにつき 1 回で描く形にまとめる。
function far(list: readonly Far[], extra: BufferGeometry[] = []) {
  const parts = list.flatMap(([grid, bearing, distance, y, scale, turn = 0]) => {
    const a = (bearing * Math.PI) / 180;
    return pieces(grid).map((g) =>
      g
        .rotateY(turn)
        .scale(scale, scale, scale)
        .translate(TOWER[0] + Math.sin(a) * distance, y, TOWER[1] - Math.cos(a) * distance),
    );
  });
  return facing(parts.concat(extra));
}

function pieces(grid: Grid, underside = false): BufferGeometry[] {
  return solidify(grid, materials, underside ? (_x, _z, _nx, ny) => ny >= 0 : undefined, true).children.flatMap((child) =>
    child instanceof Mesh ? [child.geometry] : [],
  );
}

// 見る場所は塔の中心だけ。そちらを向いた三角形と、それが使う頂点だけを画面に渡す。
// 法線と色は、町の建物（town3d-world/shape.ts）と同じ整数の 4 つ組にする。色の 4 つ目は、three.js が不透明度として使う。
function facing(parts: BufferGeometry[]) {
  const g = mergeGeometries(parts),
    pos = g.getAttribute("position"),
    nor = g.getAttribute("normal"),
    col = g.getAttribute("color"),
    was = g.index!.array,
    keep: number[] = [];
  for (let i = 0; i < was.length; i += 3) {
    const v = was[i]!,
      x = TOWER[0] - pos.getX(v),
      y = EYE - pos.getY(v),
      z = TOWER[1] - pos.getZ(v);
    if (x * nor.getX(v) + y * nor.getY(v) + z * nor.getZ(v) > 0) keep.push(v, was[i + 1]!, was[i + 2]!);
  }
  const used = [...new Set(keep)],
    place = new Map(used.map((v, i) => [v, i])),
    position = new Float32Array(used.length * 3),
    normal = new Int8Array(used.length * 4),
    color = new Uint16Array(used.length * 4).fill(65535);
  used.forEach((v, i) => {
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] = pos.getComponent(v, k);
      normal[i * 4 + k] = Math.round(nor.getComponent(v, k) * 127);
      color[i * 4 + k] = Math.round(Math.min(1, col.getComponent(v, k)) * 65535);
    }
  });
  return { position, normal, color, index: new Uint32Array(keep.map((v) => place.get(v)!)) };
}

type Bump = readonly [x: number, z: number, radius: number, height: number];
// 島と山。snow より上は雪。
function mountain(w: number, d: number, bumps: readonly Bump[], seed: number, { snow = 99, sand = true, bare = 9 } = {}): Grid {
  const top = Math.max(...bumps.map((b) => b[3])) + 2,
    g = new Grid(-w, 0, -d, w - 1, top, d - 1);
  for (let x = -w; x < w; x++)
    for (let z = -d; z < d; z++) {
      let h = -1;
      for (const [cx, cz, r, t] of bumps) {
        const e = 1 - Math.hypot(x + 0.5 - cx, z + 0.5 - cz) / r;
        if (e > 0) h = Math.max(h, t * e ** 1.3 + (hash(x >> 1, z >> 1, seed) - 0.5) * t * 0.14 * Math.min(1, e * 4));
      }
      if (h < 0) continue;
      const H = Math.min(top, Math.round(h));
      for (let y = 0; y <= H; y++)
        g.set(
          x,
          y,
          z,
          sand && y === 0
            ? "ochre:2.5"
            : y >= snow - hash(x, z, seed) * 2
              ? "lime:3"
              : y >= bare + hash(x >> 1, z >> 1, seed + 2) * 3
                ? `stone:${q(1.5 + hash(x >> 1, y >> 1, z >> 1))}`
                : `grass:${q(1.5 + hash(x >> 1, z >> 1, y >> 1) * 1.25)}`,
        );
    }
  return g;
}
function cloud(seed: number, w = 16): Grid {
  const g = new Grid(-w, -1, -6, w, 9, 6);
  const puffs = Array.from(
    { length: 6 },
    (_, i) =>
      [
        (i / 5 - 0.5) * w * 1.5 + (hash(seed, i) - 0.5) * 3,
        (hash(seed, i, 2) - 0.5) * 4,
        3 + hash(seed, i, 3) * (i > 0 && i < 5 ? 4.2 : 1),
      ] as const,
  );
  for (let x = -w; x <= w; x++)
    for (let z = -6; z <= 6; z++)
      for (let y = 0; y < 9; y++)
        if (puffs.some(([a, b, r]) => ((x - a) / 1.35) ** 2 + (y * 1.15) ** 2 + (z - b) ** 2 < r * r))
          g.set(x, y, z, y === 0 ? "mist:2" : y === 1 ? "mist:2.75" : y === 2 ? "lime:2.75" : "lime:3");
  return g;
}
function ship(): Grid {
  const g = new Grid(-3, 0, -9, 3, 20, 9);
  for (let z = -8; z <= 8; z++) {
    const w = Math.abs(z) > 6 ? 1 : 2;
    g.box(-w, z < -5 ? 1 : 0, z, w, z < -4 ? 4 : 3, z, "timber:1.5");
  }
  g.box(0, 3, 4, 0, 16, 4, "timber:1").box(0, 3, -3, 0, 19, -3, "timber:1");
  g.box(0, 6, -1, 0, 17, 2, "cream:3").box(0, 6, 5, 0, 14, 8, "cream:3").box(0, 16, -3, 0, 19, -1, "red:2");
  for (const s of [-1, 1]) g.box(s, 7, -2, s, 15, 2, "cream:2.75");
  return g;
}

export function scenery() {
  // 南は多島海、北と東西は丘の向こうの山並み
  const isle = mountain(
      26,
      13,
      [
        [-12, 0, 12, 9],
        [2, 1, 14, 15],
        [15, -2, 10, 7],
      ],
      1,
    ),
    cone = mountain(
      16,
      14,
      [
        [0, 0, 14, 17],
        [7, 4, 8, 6],
      ],
      2,
      { bare: 11 },
    ),
    low = mountain(
      24,
      9,
      [
        [-10, 0, 13, 5],
        [8, 0, 14, 7],
      ],
      3,
    );
  const range = mountain(
    66,
    24,
    [
      [-44, 0, 20, 13],
      [-26, 2, 24, 19],
      [-6, -1, 28, 25],
      [14, 2, 24, 18],
      [32, 0, 25, 22],
      [48, 0, 16, 12],
    ],
    4,
    { snow: 19, sand: false, bare: 10 },
  );
  const peak = mountain(
    46,
    26,
    [
      [-22, 0, 22, 15],
      [0, 0, 27, 27],
      [22, 2, 21, 17],
    ],
    5,
    { snow: 20, sand: false, bare: 10 },
  );
  return {
    land: far(
      [
        ...ridge(),
        [isle, 198, 3300, -20, 24, 0.3],
        [cone, 171, 3900, -20, 26],
        [low, 146, 2700, -20, 20, -0.4],
        [isle, 224, 4300, -20, 30, 2],
        [low, 184, 5000, -20, 34],
        [cone, 243, 2900, -20, 20, 1],
        [low, 262, 3700, -20, 26, 0.5],
        [isle, 126, 3900, -20, 26, 1.2],
        [range, 8, 3300, -40, 46, -0.1],
        [peak, 50, 3500, -40, 38, -0.8],
        [range, 92, 3600, -40, 40, -1.5],
        [peak, 312, 3300, -40, 34, 0.8],
        [range, 282, 3900, -40, 38, 1.3],
        [ship(), 190, 1450, -12, 6, 0.9],
        [ship(), 214, 2100, -12, 7, -1.1],
        [ship(), 165, 1900, -12, 6, 1.4],
        [ship(), 140, 1500, -12, 5, 0.4],
        [ship(), 236, 1700, -12, 6, 2],
      ],
      undersides(),
    ),
    clouds: far(
      Array.from({ length: 16 }, (_, i): Far => [
        cloud(i, 12 + (i % 3) * 4),
        i * 22.5 + hash(i, 5) * 16,
        3000 + hash(i, 6) * 1500,
        640 + hash(i, 7) * 900,
        26 + hash(i, 8) * 16,
        (-(i * 22.5) * Math.PI) / 180,
      ]),
    ),
    rail: balcony(),
  };
}

// 丘の家と木は千本以上ある。ふだんの町に裏面を増やさず、見上げる下面だけ遠景に混ぜる。
function undersides() {
  const { homes, trees } = outskirts();
  function place(grids: Grid[], at: readonly Placement[]) {
    const kinds = grids.map((grid) =>
      pieces(grid, true).map((g) => {
        g.computeBoundingBox();
        return g;
      }),
    );
    return at.flatMap((spot, i) => {
      const matrix = matrixOf(spot);
      return kinds[i % kinds.length]!.flatMap((g) => {
        if (g.boundingBox!.max.y * (spot[4] ?? 1) + spot[1] <= EYE) return [];
        return [g.clone().applyMatrix4(matrix)];
      });
    });
  }
  return [...place(HOUSES.map(farHouse), homes), ...place(TREES.map(farTree), trees)];
}

// 西の丘の端に、背の違う木を並べる。
function ridge(): Far[] {
  const trees: Far[] = [];
  for (let i = 0; i < 18; i++) {
    const x = -OUTSKIRTS + CELL / 2,
      z = CELL / 2 + i * 34,
      dx = x - TOWER[0],
      dz = z - TOWER[1];
    trees.push([
      farTree(i % 3 === 0 ? 0 : 1),
      (Math.atan2(dx, -dz) * 180) / Math.PI,
      Math.hypot(dx, dz),
      hillHeight(-OUTSKIRTS, Math.floor(z / CELL) * CELL),
      3 + hash(i, 7) * 2,
      hash(i, 8) * 3,
    ]);
  }
  return trees;
}
// 展望の八角の欄干。目の高さを 0 とする。町のボクセルの半分の細かさで作り、角ごとに細い柱、上に軒。
const R = 36;
function balcony() {
  const w = Math.ceil(R * Math.tan(Math.PI / 8) * 2),
    side = new Grid(-w, -64, -4, w, 56, 6);
  side.box(-w, -63, -3, w, -58, 5, (_, y) => `cream:${y === -58 ? 2.5 : 1.5}`);
  for (let x = -w; x <= w; x++) {
    const k = ((x % 6) + 6) % 6;
    for (let y = -57; y <= -43; y++) {
      const r = y === -57 || y === -43 || (y > -54 && y < -48) ? 1 : 0;
      if (Math.abs(k - 3) <= r) side.box(x, y, 1 - r, x, y, 1 + r, "cream:2");
    }
  }
  side.box(-w, -42, -1, w, -40, 3, (x, y) => `cream:${y === -40 ? (((x % 12) + 12) % 12 === 0 ? 2 : 2.5) : y === -42 ? 1.25 : 2}`);
  side.box(-w, 47, -2, w, 50, 4, "timber:1.25");
  for (let x = -w; x <= w; x++) {
    const k = ((x % 6) + 6) % 6;
    side.box(x, 51 - (k === 0 || k === 5 ? 1 : 0), -4, x, 56, 6, `red:${k === 0 ? 1 : 2}`);
  }
  const post = new Grid(-3, -64, -3, 1, 56, 1);
  post.box(-2, -63, -2, 0, 50, 0, (_, y) => `stone:${q(2 + (hash(y >> 3) - 0.5) * 0.5)}`);
  for (const [a, b] of [
    [-63, -57],
    [-44, -39],
    [42, 50],
  ] as const)
    post.box(-3, a, -3, 1, b, 1, (_, y) => `cream:${y === b ? 2.5 : 1.75}`);

  const sides = pieces(side),
    posts = pieces(post);
  const parts = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4).flatMap((a) => [
    ...sides.map((g) => g.clone().scale(0.5, 0.5, 0.5).translate(0, 0, R).rotateY(a)),
    ...posts.map((g) =>
      g
        .clone()
        .scale(0.5, 0.5, 0.5)
        .translate(0, 0, R / Math.cos(Math.PI / 8))
        .rotateY(a + Math.PI / 8),
    ),
  ]);
  return facing(parts.map((g) => g.translate(TOWER[0], EYE, TOWER[1])));
}
