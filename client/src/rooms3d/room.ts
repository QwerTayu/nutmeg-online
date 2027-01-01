import { colorHex } from "@nutmeg/shared";
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  PointLight,
  Raycaster,
  Sphere,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { type Light, NOON } from "../daylight";
import { color, createMaterials, lamps } from "../voxel/grid";
import { font, text } from "../voxel/news";
import { FOCUS_HEIGHT } from "../view3d";
import type { PackedPart, PackedRoom, PackedSkin } from "./pack";
import type { Pane, Screen } from "./rooms";

// 組み立てた部屋（pack.ts）を、three.js の部品にする。重い計算はしないので、画面の側で、入ったその場で作れる。
// 出し入れするのは indoors.ts。出たときに、形・材質・絵を片付ける。

// 点の光の届く長さと、遠ざかるときの弱まり方。見本（docs/design/voxel/src/inside.js）と同じ値。
const REACH = 330, DECAY = 1.1;
// 見る側にこれより背を向けた壁は隠す（-1〜1。0 は、壁を真横から見る向き）。見本と同じ値。
const TURNED_AWAY = -0.12;
// 自分の体の半分の幅。面の端のすぐ横に、体の縁だけが隠れるときも透かす。
const BODY = 10;
// 透かした物の濃さ。
const FADED = 0.25;

// 部屋の中のひとまとまりの見せ方。faded は、向こうが見えるように透かす。
export type Look = "shown" | "faded" | "hidden";

// カメラ（eye）から見て、面が自分（me は足元のあたり）か部屋の中を隠すときの見せ方。
// 見る側に背を向けた壁は、部屋の中をふさぐので消す（見本と同じ）。そのほかは、自分を隠すときだけ透かす。
export function lookOf({ from, to, height, inward }: Screen, eye: Vector3, me: Vector3): Look {
  const dx = eye.x - me.x, dz = eye.z - me.z, flat = Math.hypot(dx, dz);
  if (inward !== undefined && inward[0] * dx + inward[1] * dz <= TURNED_AWAY * flat) return "hidden";
  // 真上から見て、自分からカメラへの線（s = 0〜1）が、面の線（u。from から測った長さ）と交わる所を探す。
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]), wx = (to[0] - from[0]) / length, wz = (to[1] - from[1]) / length;
  const cross = dx * wz - dz * wx;
  if (Math.abs(cross) < 1e-6) return "shown";
  const ax = from[0] - me.x, az = from[1] - me.z;
  const s = (ax * wz - az * wx) / cross, u = (ax * dz - az * dx) / cross;
  // 面の線の上での、体の半分の幅。斜めに見るほど長くなる。
  const half = (BODY * flat) / Math.abs(cross);
  // 足元からカメラへの線が、面の上を越えていれば隠れない。
  return s > 0 && s < 1 && u > -half && u < length + half && me.y + (eye.y - me.y) * s < height ? "faded" : "shown";
}

// 天井の梁とカメラの近い面の分。カメラが天井からこれだけ下に来るまで、天井と、見る側の壁を出さない。
const UNDER_CEILING = 12;

// 壁 screen が、部屋の中の自分（me）と、外のカメラ（eye）の間にあるか。
const between = ({ from, inward }: Screen, eye: Vector3, me: Vector3): boolean => {
  const side = ({ x, z }: Vector3) => inward === undefined ? 0 : inward[0] * (x - from[0]) + inward[1] * (z - from[1]);
  return side(eye) < 0 && side(me) > 0;
};

const UP = new Vector3(0, 1, 0);

// ふだんの材質と、透かしたときの材質。
type Coat = { readonly plain: Material; readonly faded: Material };
type Skin = { readonly mesh: Mesh; readonly coat: Coat };
export const fadedOf = (plain: Material): Material => Object.assign(plain.clone(), { transparent: true, opacity: FADED, depthWrite: false });

export class Room {
  readonly group = new Group();
  private extras?: Group;

  get extended(): boolean { return this.extras !== undefined; }

  // 本体と同じ材質を使い、部屋を出たら非表示の部品もまとめて dispose する。
  extend(parts: readonly PackedPart[]): void {
    if (this.extras) return;
    this.extras = new Group();
    for (const part of parts) this.extras.add(this.build(part).group);
    this.group.add(this.extras);
  }
  // 自分を隠すことのあるひとまとまり。look が今の見せ方。
  private readonly covers: { readonly group: Group; readonly skins: readonly Skin[]; readonly screens: readonly Screen[]; look: Look }[] = [];
  private readonly voxels = createMaterials();
  // 窓の硝子は、外の空の色。
  private readonly glass = new MeshBasicMaterial();
  private readonly glows: readonly { readonly light: PointLight; readonly power: number; readonly always: boolean }[];
  private readonly coats = new Map<Material, Coat>();

  // 天井の高さ。天井のない部屋では undefined。
  private readonly ceiling: number | undefined;

  constructor(room: PackedRoom, light = NOON) {
    this.ceiling = room.ceiling;
    for (const part of room.parts) {
      const { group, skins } = this.build(part);
      if (part.screens.length > 0) this.covers.push({ group, skins, screens: part.screens, look: "shown" });
      this.group.add(group);
    }
    this.glows = room.glows.map(({ at, power, always = false, reach = REACH }) => {
      // 灯りの色。見本の #ffb45e は design-tokens にないので、窓の灯り（voxel/grid.ts）と同じ、いちばん近い灯りの素材の色を使う。
      const light = new PointLight(color("glow:0.75"), 0, reach, DECAY);
      light.position.set(...at);
      this.group.add(light);
      return { light, power, always };
    });
    this.shine(light);
  }

  // 確かめるときに読む、窓の外の色と、点の光の強さの和。
  painted(): { readonly glass: string; readonly glow: number } {
    return { glass: this.glass.color.getHexString(), glow: this.glows.reduce((sum, { light }) => sum + light.intensity, 0) };
  }

  // 窓の外の色・窓の灯り・点の光を、時刻の光にする。透かした材質も一緒に替える。
  shine({ mid, pane, lamp }: Light): void {
    lamps(this.voxels, pane);
    this.glass.color.copy(mid);
    const window = this.coats.get(this.voxels.pane)?.faded, glass = this.coats.get(this.glass)?.faded;
    if (window instanceof MeshLambertMaterial) window.emissiveIntensity = pane;
    if (glass instanceof MeshBasicMaterial) glass.color.copy(mid);
    for (const { light, power, always } of this.glows) light.intensity = power * (always ? 30 + lamp * 90 : 12 + lamp * 150);
  }

  // 確かめるときに読む。天井の高さ（なければ null）と、天井と下向きの面を出しているか。
  get lid(): { readonly height: number | null; readonly shown: boolean } {
    return { height: this.ceiling ?? null, shown: this.extras?.visible ?? false };
  }

  // カメラ（eye）が天井より下にあるか。見え方を切り替える途中で、上から天井を出すと、部屋がふたで隠れる。
  under(eye: Vector3): boolean {
    return this.ceiling === undefined || eye.y < this.ceiling - UNDER_CEILING;
  }

  // カメラ（eye）から見て、部屋の中をふさぐ壁を消し、自分（me）を隠す物を透かす。
  // whole なら（自分の目線）、どの壁も消さず、何も透かさない。ただし、見え方を切り替える途中で、カメラがまだ壁の外にある間は、その壁を出さない。
  look(eye: Vector3, me: Vector3, whole = false): void {
    if (this.extras) this.extras.visible = whole;
    for (const cover of this.covers) {
      const looks = !whole ? cover.screens.map(screen => lookOf(screen, eye, me))
        : this.ceiling !== undefined && cover.screens.some(screen => between(screen, eye, me)) ? ["hidden"] : [];
      const look = looks.includes("hidden") ? "hidden" : looks.includes("faded") ? "faded" : "shown";
      if (look === cover.look) continue;
      cover.look = look;
      cover.group.visible = look !== "hidden";
      for (const { mesh, coat } of cover.skins) mesh.material = look === "faded" ? coat.faded : coat.plain;
    }
  }

  looks(): readonly Look[] {
    return this.covers.map(({ look }) => look);
  }

  // カメラ（eye）から自分（me。足元から FOCUS_HEIGHT 上）の体の 18 点を見て、消しも透かしもしていない物に隠れない点の割合（0〜1）。
  seen(eye: Vector3, me: Vector3): number {
    const solid: Mesh[] = [];
    this.group.traverseVisible(o => { if (o instanceof Mesh && !(o.material as Material).transparent) solid.push(o); });
    const side = new Vector3().crossVectors(UP, eye.clone().sub(me)).normalize(), ray = new Raycaster();
    const points = [3, 8, 13, 18, 23, 28].flatMap(h => [-5, 0, 5].map(d => new Vector3(me.x, me.y - FOCUS_HEIGHT + h, me.z).addScaledVector(side, d)));
    return points.filter(point => {
      ray.set(eye, point.clone().sub(eye).normalize());
      ray.far = eye.distanceTo(point) - 9;
      return ray.intersectObjects(solid, false).length === 0;
    }).length / points.length;
  }

  dispose(): void {
    this.group.traverse(o => { if (o instanceof Mesh) o.geometry.dispose(); });
    for (const { plain, faded } of this.coats.values()) {
      if (plain instanceof MeshLambertMaterial) plain.map?.dispose();
      plain.dispose();
      faded.dispose();
    }
    for (const material of [...Object.values(this.voxels), this.glass]) {
      if (!this.coats.has(material)) material.dispose();
    }
  }

  private coat(plain: Material): Coat {
    const made = this.coats.get(plain);
    if (made !== undefined) return made;
    const coat = { plain, faded: fadedOf(plain) };
    this.coats.set(plain, coat);
    return coat;
  }

  // ひとまとまりの物を、材質ごとに 1 つの Mesh にする。描く回数は、中の物の数によらない。
  private build({ at, skins: packed, glass, sign, ceiling }: PackedPart): { readonly group: Group; readonly skins: readonly Skin[] } {
    const group = new Group(), skins: Skin[] = [];
    const add = (material: Material, geometry: BufferGeometry) => {
      const mesh = new Mesh(geometry, material);
      mesh.receiveShadow = material === this.voxels.solid;
      mesh.castShadow = mesh.receiveShadow && !ceiling;
      group.add(mesh);
      skins.push({ mesh, coat: this.coat(material) });
    };
    for (const skin of packed) add(this.voxels[skin.kind], unpack(skin));
    if (glass.length > 0) add(this.glass, mergeGeometries(glass.map(plane)));
    if (sign !== undefined) add(new MeshLambertMaterial({ map: lettering(sign.text) }), plane(sign));
    group.position.set(at.x, 0, at.z);
    group.rotation.y = at.turn;
    return { group, skins };
  }
}

function unpack({ position, normal, color: tone, index, sphere: { center, radius } }: PackedSkin): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 4, true));
  geometry.setAttribute("color", new BufferAttribute(tone, 4, true));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.boundingSphere = new Sphere(new Vector3(...center), radius);
  return geometry;
}
const plane = ({ x, y, z, w, h }: Pane): PlaneGeometry => new PlaneGeometry(w, h).translate(x, y, z);

// 看板の文字。木の板に明るい字で書く。長い名前は、板に収まるまで字を小さくする。
function lettering(name: string) {
  return text(400, 100, g => {
    g.fillStyle = colorHex("wood-deep");
    g.fillRect(0, 0, 400, 100);
    g.fillStyle = colorHex("cream-light");
    g.font = font(700, 58);
    const size = Math.floor(58 * Math.min(1, 376 / g.measureText(name).width));
    g.font = font(700, size);
    g.textAlign = "center";
    g.fillText(name, 200, 50 + size * 0.345);
  });
}
