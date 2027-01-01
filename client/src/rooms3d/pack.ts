import { belfry } from "./belfry";
import { library } from "./library";
import type { Workshop } from "@nutmeg/shared";
import { type BufferGeometry, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type VoxelMaterials, createMaterials, solidify } from "../voxel/grid";
import { market } from "./market";
import { arena } from "./arena";
import { type Part, type RoomPlan, office, tavern, workshop } from "./rooms";

// 部屋の組み立て図（rooms.ts）から、GPU に渡す頂点を作る。速い機械でも、案内所で 0.1 秒、闘技場で 1 秒かかるので、Worker の中でする
// （client/src/town3d-world/shapes.ts の仕事 "room"）。three.js の部品にするのは、画面の側の room.ts。

// どの部屋か。工房は、ギルドの色・人数・段などで形が変わる。
export type RoomOrder = "belfry" | "office" | "tavern" | "arena" | "library" | "market" | Workshop;

// ひとまとまりの物のうち、同じ塗り方の面をまとめたもの。
export type PackedSkin = {
  readonly kind: keyof VoxelMaterials;
  readonly position: Float32Array<ArrayBuffer>;
  readonly normal: Int8Array<ArrayBuffer>;
  readonly color: Uint16Array<ArrayBuffer>;
  readonly index: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
  // 全体を囲む球。画面に入るかを見るのに使う。画面の側で頂点を数え直さないように、ここで出しておく。
  readonly sphere: { readonly center: readonly [number, number, number]; readonly radius: number };
};
export type PackedPart = Omit<Part, "pieces"> & { readonly skins: readonly PackedSkin[] };
export type PackedRoom = { readonly parts: readonly PackedPart[]; readonly glows: RoomPlan["glows"] };

const UP = new Vector3(0, 1, 0), KINDS = ["solid", "glow", "pane"] as const;

const plans = { belfry, office, tavern, arena, library, market };
export const packRoom = (order: RoomOrder): PackedRoom => pack(typeof order === "string" ? plans[order]() : workshop(order));

export const pack = ({ parts, glows }: RoomPlan): PackedRoom => ({
  parts: parts.map(({ pieces, ...part }) => ({ ...part, skins: skinsOf(pieces) })),
  glows,
});

// ひとまとまりの物を、塗り方ごとに 1 つの形にまとめる。描く回数は、中の物の数によらない。
function skinsOf(pieces: Part["pieces"]): PackedSkin[] {
  const materials = createMaterials(), shapes = new Map<keyof VoxelMaterials, BufferGeometry[]>();
  for (const { grid, at, cull } of pieces) {
    for (const mesh of solidify(grid, materials, cull).children) {
      if (!(mesh instanceof Mesh)) continue;
      const kind = KINDS.find(name => materials[name] === mesh.material)!, list = shapes.get(kind) ?? [];
      shapes.set(kind, list);
      for (const [x, y, z, turn = 0, scale = 1] of at) {
        const matrix = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(scale, scale, scale));
        const geometry = mesh.geometry as BufferGeometry;
        list.push((at.length === 1 ? geometry : geometry.clone()).applyMatrix4(matrix));
      }
    }
  }
  return [...shapes].map(([kind, list]) => {
    const merged = mergeGeometries(list);
    merged.computeBoundingSphere();
    const { center, radius } = merged.boundingSphere!, floats = (name: string) => merged.getAttribute(name).array as Float32Array<ArrayBuffer>;
    // 回した後の位置は小数のまま残す。法線と色は、町の建物（town3d-world/shape.ts）と同じ精度で、4 つ組にそろえる。色の 4 つ目は、three.js が不透明度として使う。
    const n = floats("normal"), c = floats("color"), count = n.length / 3, normal = new Int8Array(count * 4), color = new Uint16Array(count * 4);
    for (let i = 3; i < color.length; i += 4) color[i] = 65535;
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
      normal[i * 4 + k] = Math.round(n[i * 3 + k]! * 127);
      color[i * 4 + k] = Math.round(Math.min(1, c[i * 3 + k]!) * 65535);
    }
    return {
      kind, position: floats("position"), normal, color,
      index: merged.getIndex()!.array as Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
      sphere: { center: [center.x, center.y, center.z], radius },
    };
  });
}
