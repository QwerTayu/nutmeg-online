import { DAYLIGHT, type TownMap, type Workshop, colorHex, workshopId } from "@nutmeg/shared";
import {
  type BufferGeometry,
  Group,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Raycaster,
  type Scene,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { color, createMaterials, lamps, solidify } from "../voxel/grid";
import { font, text } from "../voxel/news";
import { type Pane, type Part, type RoomPlan, type Screen, office, tavern, workshop } from "./rooms";

// 部屋の組み立て図（rooms.ts）を three.js の形にして、町の画面（client/src/town3d.ts）に出す。
// 部屋に入ったときに作り、出たときに形・材質・絵を片付ける。

// 光は、町の画面と同じ昼（docs/design/tokens.json の daylight.day）。
const DAY = DAYLIGHT.day;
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

const UP = new Vector3(0, 1, 0);

// ふだんの材質と、透かしたときの材質。
type Coat = { readonly plain: Material; readonly faded: Material };
type Skin = { readonly mesh: Mesh; readonly coat: Coat };

class Room {
  readonly group = new Group();
  // 自分を隠すことのあるひとまとまり。look が今の見せ方。
  private readonly covers: { readonly group: Group; readonly skins: readonly Skin[]; readonly screens: readonly Screen[]; look: Look }[] = [];
  private readonly voxels = createMaterials();
  // 窓の硝子は、昼の空の色。
  private readonly glass = new MeshBasicMaterial({ color: DAY.mid });
  private readonly coats = new Map<Material, Coat>();

  constructor(plan: RoomPlan) {
    lamps(this.voxels, DAY.pane);
    for (const part of plan.parts) {
      const { group, skins } = this.build(part);
      if (part.screens.length > 0) this.covers.push({ group, skins, screens: part.screens, look: "shown" });
      this.group.add(group);
    }
    for (const { at, power, always } of plan.glows) {
      // 灯りの色。見本の #ffb45e は design-tokens にないので、窓の灯り（voxel/grid.ts）と同じ、いちばん近い灯りの素材の色を使う。
      const light = new PointLight(color("glow:0.75"), power * (always ? 30 + DAY.lamp * 90 : 12 + DAY.lamp * 150), REACH, DECAY);
      light.position.set(...at);
      this.group.add(light);
    }
  }

  // カメラ（eye）から見て、部屋の中をふさぐ壁を消し、自分（me）を隠す物を透かす。
  look(eye: Vector3, me: Vector3): void {
    for (const cover of this.covers) {
      const looks = cover.screens.map(screen => lookOf(screen, eye, me));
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

  // カメラ（eye）から自分（me）の体の 18 点を見て、消しも透かしもしていない物に隠れない点の割合（0〜1）。
  seen(eye: Vector3, me: Vector3): number {
    const solid: Mesh[] = [];
    this.group.traverseVisible(o => { if (o instanceof Mesh && !(o.material as Material).transparent) solid.push(o); });
    const side = new Vector3().crossVectors(UP, eye.clone().sub(me)).normalize(), ray = new Raycaster();
    const points = [3, 8, 13, 18, 23, 28].flatMap(h => [-5, 0, 5].map(d => new Vector3(me.x, h, me.z).addScaledVector(side, d)));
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
    this.voxels.pane.dispose(); // 部屋の物には使っていないので、coats に入らない
  }

  private coat(plain: Material): Coat {
    const made = this.coats.get(plain);
    if (made !== undefined) return made;
    const faded = plain.clone();
    Object.assign(faded, { transparent: true, opacity: FADED, depthWrite: false });
    const coat = { plain, faded };
    this.coats.set(plain, coat);
    return coat;
  }

  // ひとまとまりの物を、材質ごとに 1 つの Mesh にまとめる。描く回数は、中の物の数によらない。
  private build({ at, pieces, glass, sign }: Part): { readonly group: Group; readonly skins: readonly Skin[] } {
    const group = new Group(), skins: Skin[] = [], shapes = new Map<Material, BufferGeometry[]>();
    const add = (material: Material, geometry: BufferGeometry) => { shapes.set(material, [...(shapes.get(material) ?? []), geometry]); };
    for (const { grid, at } of pieces) {
      for (const mesh of solidify(grid, this.voxels).children) {
        if (!(mesh instanceof Mesh)) continue;
        for (const [x, y, z, turn = 0, scale = 1] of at) {
          const matrix = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UP, turn), new Vector3(scale, scale, scale));
          add(mesh.material, (mesh.geometry as BufferGeometry).clone().applyMatrix4(matrix));
        }
      }
    }
    for (const pane of glass) add(this.glass, plane(pane));
    if (sign !== undefined) add(new MeshLambertMaterial({ map: lettering(sign.text) }), plane(sign));
    for (const [material, geometries] of shapes) {
      const mesh = new Mesh(mergeGeometries(geometries), material);
      mesh.castShadow = mesh.receiveShadow = material === this.voxels.solid;
      group.add(mesh);
      skins.push({ mesh, coat: this.coat(material) });
    }
    group.position.set(at.x, 0, at.z);
    group.rotation.y = at.turn;
    return { group, skins };
  }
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

// 自分のいるマップの部屋を 1 つだけ持つ。
export class Rooms {
  private readonly scene: Scene;
  private shown: { readonly key: string; readonly room: Room; readonly ms: number } | undefined;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  // map の部屋を出し、前の部屋を片付ける。部屋のないマップ（屋外）では、片付けるだけで false を返す。
  // 町の地図が替わるたびに呼ばれるので、部屋の形が同じなら作り直さない。
  show(map: TownMap, workshops: readonly Workshop[]): boolean {
    const shop = workshops.find(s => workshopId(s.plot) === map.id);
    const plan = shop !== undefined ? () => workshop(shop) : map.id === "tavern" ? tavern : map.id === "harbor-office" ? office : undefined;
    const key = shop === undefined ? map.id : [map.id, shop.name, shop.kind, shop.color, shop.members, shop.stage].join("\n");
    if (plan !== undefined && this.shown?.key === key) return true;
    if (this.shown !== undefined) {
      this.scene.remove(this.shown.room.group);
      this.shown.room.dispose();
      this.shown = undefined;
    }
    if (plan === undefined) return false;
    const start = performance.now(), room = new Room(plan());
    this.scene.add(room.group);
    this.shown = { key, room, ms: performance.now() - start };
    return true;
  }

  // カメラを置いたあとに、毎フレーム呼ぶ。me は自分の足元のあたり。
  look(eye: Vector3, me: Vector3): void {
    this.shown?.room.look(eye, me);
  }

  // 確かめるときに読む。今出している部屋の、壁と仕切りの見せ方・自分の体の見えている割合・組み立てにかかった時間（ms）。屋外では null。
  drawn(eye: Vector3, me: Vector3): { readonly looks: readonly Look[]; readonly seen: number; readonly ms: number } | null {
    return this.shown === undefined ? null : { looks: this.shown.room.looks(), seen: this.shown.room.seen(eye, me), ms: this.shown.ms };
  }
}
