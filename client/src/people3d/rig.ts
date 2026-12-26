import { HAIR_RAMPS, MATERIAL_RAMPS, type PaletteName, SKIN_RAMPS, colorHex } from "@nutmeg/shared";
import { BufferGeometry, Color, Float32BufferAttribute, Group } from "three";
import { type Body, HAIR, JOINTS, type Joint, PARENT, type PartName, SPECIES, baseBody, head } from "./body";
import type { Look } from "./look";
import { HATS, MAIN, OUTFITS } from "./outfits";
import { type Paint, STEP, type Vox, cellOf } from "./vox";

// 姿から、住人 1 人分の部品の形と、部品をつなぐ関節を作る。見本の docs/design/voxel/src/rig.js を写したもの。
// 見本は部品ごとに Mesh を作るが、こちらは形だけを返し、people.ts が全員の部品を 1 つの BatchedMesh で描く。

const JOINT_NAMES = Object.keys(JOINTS) as Joint[];
const DARKEST = 0, DARK = 1, MIDDLE = 2;

// 部品ごとのボクセル。
export function shapes(look: Look): Body {
  const p = baseBody();
  head(p, look);
  HAIR[look.hair](p.head);
  OUTFITS[look.outfit](p);
  HATS[look.hat](p.head);
  SPECIES[look.species](p);
  // かぶり物の色は染めない。染めるのは、衣装の主な布だけ。
  const main = MAIN[look.outfit];
  for (const [name, vox] of partsOf(p)) {
    if (name === "head") continue;
    for (const [key, paint] of vox.cells) if (paint.startsWith(`${main}:`)) vox.cells.set(key, `dye:${Number(paint.split(":")[1])}`);
  }
  p.armR = p.armR.mirrored();
  p.foreR = p.foreR.mirrored();
  return p;
}

export const partsOf = (body: Body) => Object.entries(body) as [PartName, Vox][];

// 塗りの名前を、この姿の色にする。
function painter(look: Look): (paint: Paint) => Color {
  const ramps = { ...MATERIAL_RAMPS, skin: SKIN_RAMPS[look.skin], hair: HAIR_RAMPS[look.hairColor], dye: MATERIAL_RAMPS[look.dye] };
  const skin = (shade: 0 | 2) => new Color(ramps.skin[shade]);
  const palette = (name: PaletteName) => new Color(colorHex(name));
  const iris = MATERIAL_RAMPS[look.eye];
  const colors = new Map<Paint, Color>([
    ["white:0", palette("cream-light")],
    ["iris:0", new Color(iris[DARKEST]).lerp(new Color(iris[DARK]), 0.5)],
    ["iris:1", new Color(iris[MIDDLE])],
    ["blush:0", skin(MIDDLE).lerp(palette("roof-base"), 0.32)],
    ["mouth:0", skin(DARKEST).lerp(palette("roof-shade"), 0.45)],
    ["lash:0", skin(DARKEST).lerp(palette("ink-deep"), 0.6)],
    ["inner:0", skin(MIDDLE).lerp(palette("blossom"), 0.22)],
  ]);
  return (paint) => {
    let color = colors.get(paint);
    if (color === undefined) {
      const [surface, shade] = paint.split(":") as [keyof typeof ramps, string];
      const hex = ramps[surface]?.[Number(shade)];
      if (hex === undefined) throw new Error(`住人の色 ${paint} がない`);
      colors.set(paint, (color = new Color(hex)));
    }
    return color;
  };
}

// 面の向き（n）と、面の 2 つの辺の向き（u・v）。x・y・z の番号と符号で書く。
const FACES = ([
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
] as const).map(([n, u, v]) => {
  const step = (axis: readonly [number, number, number]) => axis[0] * STEP[0] + axis[1] * STEP[1] + axis[2] * STEP[2];
  return { n, u, v, toN: step(n), toU: step(u), toV: step(v) };
});
const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
// 角のまわりのボクセルの数ごとの明るさ。
const SHADE = [0.5, 0.7, 0.86, 1] as const;

// 見える面だけを作り、となりのボクセルから計算した陰を頂点の色に焼き込む。形は offset だけずらし、scale 倍にする。
function mesh(vox: Vox, color: (paint: Paint) => Color, scale: number, offset: readonly [number, number, number]): BufferGeometry {
  const position: number[] = [], normal: number[] = [], rgb: number[] = [], index: number[] = [];
  const solid = (key: number) => vox.cells.has(key);
  for (const [key, paint] of vox.cells) {
    const [x, y, z] = cellOf(key);
    const c = color(paint);
    // 白目と瞳は、陰で暗くしない。
    const flat = paint.startsWith("white") || paint.startsWith("iris");
    for (const { n, u, v, toN, toU, toV } of FACES) {
      const front = key + toN;
      if (solid(front)) continue;
      const base = position.length / 3;
      const light = CORNERS.map(([i, j]) => {
        const a = solid(front + (i * 2 - 1) * toU), b = solid(front + (j * 2 - 1) * toV);
        const corner = solid(front + (i * 2 - 1) * toU + (j * 2 - 1) * toV);
        const o = flat ? 1 : SHADE[a && b ? 0 : (3 - Number(a) - Number(b) - Number(corner)) as 0 | 1 | 2 | 3];
        position.push(
          (x + (n[0] > 0 ? 1 : 0) + u[0] * i + v[0] * j) * scale + offset[0],
          (y + (n[1] > 0 ? 1 : 0) + u[1] * i + v[1] * j) * scale + offset[1],
          (z + (n[2] > 0 ? 1 : 0) + u[2] * i + v[2] * j) * scale + offset[2],
        );
        normal.push(...n);
        // 影は黒でなく、青紫へ寄せる。
        rgb.push(c.r * o, c.g * (o * 0.98 + 0.02 * o * o), c.b * (o + (1 - o) * 0.22));
        return o;
      }) as [number, number, number, number];
      if (light[0] + light[2] > light[1] + light[3]) index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else index.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(rgb, 3));
  geometry.setIndex(index);
  return geometry;
}

// 部品を、関節からどれだけずらすか。体の部品は奇数の幅なので、奥行きを半ボクセル戻して中心軸に合わせる。
function offsetOf(name: PartName, look: Look): readonly [number, number, number] {
  if (name === "lids") return [0, 0, -0.44];
  if (name === "torso" || name === "head") return [0, 0, -0.5];
  // 猫の耳は、つばのある帽子の上に出す。
  if (name === "earL" || name === "earR") return [0, look.species === "cat" && (look.hat === "cap" || look.hat === "straw") ? 2 : 0, -0.5];
  return [0, 0, 0];
}

export type Joints = Readonly<Record<Joint, Group>>;
export type Figure = {
  // 足元の真ん中。+z が正面。
  readonly root: Group;
  readonly joints: Joints;
  readonly parts: readonly { readonly joint: Joint; readonly geometry: BufferGeometry }[];
  // 立っているときの、いちばん高いところ（ボクセル）。耳とかぶり物を含む。
  readonly top: number;
};

export function build(look: Look): Figure {
  const root = new Group();
  const joints = Object.fromEntries(JOINT_NAMES.map((name) => [name, new Group()])) as Record<Joint, Group>;
  for (const name of JOINT_NAMES) {
    const [x, y, z] = JOINTS[name];
    joints[name].position.set(x, y, z);
    (name === "hips" ? root : joints[PARENT[name]]).add(joints[name]);
  }
  root.updateMatrixWorld(true);
  const color = painter(look);
  let top = 0;
  const parts = partsOf(shapes(look)).map(([joint, vox]) => {
    // 関節で重なる袖や裾の面が、同じ平面に並んでちらつくのを避ける。
    const scale = joint.startsWith("fore") || joint.startsWith("shin") ? 0.975 : 1;
    const geometry = mesh(vox, color, scale, offsetOf(joint, look));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    top = Math.max(top, joints[joint].matrixWorld.elements[13] + (geometry.boundingBox?.max.y ?? 0));
    return { joint, geometry };
  });
  return { root, joints, parts, top };
}
