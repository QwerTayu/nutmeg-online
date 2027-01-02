import {
  decodeLook,
  type MapId,
  type MemberId,
  type Motion,
  type Presence,
  type TownMap,
  WORLD_SCALE,
  OUTDOOR,
  locate,
  roleHex,
  settle,
} from "@nutmeg/shared";
import {
  Group,
  InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  RingGeometry,
  type Scene,
  Vector2,
  Vector3,
} from "three";
import type { TownConnection } from "../connection";
import type { Size } from "../framing";
import { stickDirection } from "../stick";
import { feetAt, slopeAt } from "../town3d-world/relief";
import { VOXELS } from "../view3d";
import { Crowd } from "./crowd";
import { appearance, dice, lookOf } from "./look";
import { type Gait, pose } from "./motion";
import { ICON_SIZE, NAMEPLATE_HEIGHT, Nameplate, nameplateLayer } from "./nameplate";
import { type Badge, LEVEL, type Naming, badgeAt, levelOf } from "./naming";
import { type Figure, build } from "./rig";

// 3D の町にいる人（ボットを含む）。ボクセルの住人と、頭の上の名前の札（ほかの人は、ふだんは丸いアイコンだけ）と、自分の足元の輪を描く。
// 毎フレーム、show（人を動かす）→ カメラを置く → label（札を頭の上に置く）の順に呼ぶ（client/src/town3d.ts）。

// 向きを変える速さ（1 秒あたり、残りの角度の何倍を詰めるか）。
const TURN_SPEED = 14;
// 歩く動きと待機の動きを切り替えるときに、前の姿勢から移る時間（秒）。
const GAIT_SECONDS = 0.12;
// マウスがだれの上にあるかを調べ直す間隔（ミリ秒）。
const HOVER_MS = 100;
// 頭のいちばん高いところと、札の間（ボクセル）。カメラは斜め上から見下ろすので、頭の奥の縁や帽子のつばは、頭の真ん中より上に映る。その分を空ける。
const PLATE_GAP = 5;
// 自分の目線で、自分からこの距離（ボクセル）より近い人の体は描かない。カメラが体の中に入り、体の裏や手足が画面を覆う。
const TOUCHING = 11;
// まだ組み立てていない人の背（ボクセル）。
const USUAL_TOP = WORLD_SCALE.personTiles * VOXELS;
// 端末で動きを減らす設定にしているときは、手足を動かさず、この時刻（秒）の姿勢で止める（見本と同じ）。
const CALM_SECONDS = 2;

// 画面の上の、頭の位置（CSS px。町の canvas の左上が 0,0）。
export type Head = {
  // 頭のすぐ上（名前の札の下の端の真ん中）。
  readonly x: number;
  readonly y: number;
  // 名前の札の上の端。吹き出しとスタンプは、ここから上に積む。アイコンだけを出しているときも同じ高さなので、名前を出しても動かない。
  readonly top: number;
  // 頭が画面の中にあるか。外なら、名前の札は出していない。
  readonly onScreen: boolean;
};

// 船に乗っている間の、足元の場所と、歩いて降りる向き（甲板に立っている間は undefined）。client/src/display3d/arrival.ts が決める。
export type Aboard = { readonly feet: Vector3; readonly heading: number | undefined };
// 船で着く途中の人たち。null の人は、船が沖へ迎えに行くまで、まだどこにも見せない。
export type Riders = ReadonlyMap<MemberId, Aboard | null>;

type Person = {
  readonly plate: Nameplate;
  readonly seed: number;
  // 住人の形。初めて同じマップに来たときに組み立てる。
  figure: Figure | undefined;
  look?: Presence["look"];
  // 自分と同じマップにいるか。
  here: boolean;
  readonly feet: Vector3;
  // 今の向きと、向きたい向き（真上から見て、南を向くと 0、東を向くと 90 度。ラジアン）。
  facing: number;
  heading: number;
  gait: Gait;
  gaitSeconds: number;
  head: Head | null;
  // カメラに近いほど大きい（label が決める）。
  near: number;
};

// 町の canvas の上の場所（CSS px。左上が 0,0）。
type Spot = { readonly x: number; readonly y: number };

// 進む向き。歩き終えていれば、最後に進んだ向き。扉をくぐったあとのように、1 歩も歩いていなければ undefined。
export function headingOf({ path }: Motion, next: number): number | undefined {
  const i = Math.min(next, path.length - 1);
  const from = path[i - 1], to = path[i];
  return from && to && Math.atan2(to.x - from.x, to.y - from.y);
}

// 今の向きを、近い方へ回して、向きたい向きに rate だけ近づける。
export function turnToward(facing: number, heading: number, rate: number): number {
  const apart = heading - facing;
  return facing + Math.atan2(Math.sin(apart), Math.cos(apart)) * rate;
}

// 住人に当たる光（主の光と全体の光の強さの和）がこれより暗いときは、暗い分だけ、住人の色を明るくする。
// 夜の屋外（2.1）だけが大きく下回る。夜の住人は、夕方の住人に近い明るさになる。
const ENOUGH = 3.6;

export class People {
  // 住人と、自分の足元の輪。掲示板に寄っている間は、まとめて隠す（client/src/display3d/display.ts）。
  readonly root = new Group();
  private readonly town: TownConnection;
  private readonly scene: Scene;
  private readonly crowd = new Crowd();
  private readonly layer: HTMLElement;
  private readonly ring = new Mesh(
    new RingGeometry(0.44 * VOXELS, 0.56 * VOXELS, 32).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: roleHex("nameplate-text") }),
  );
  private readonly people = new Map<MemberId, Person>();
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private shownAt: number | undefined;
  private readonly above = new Vector3();
  // 最後に描いたときのカメラと、画面の大きさと、頭の上に出したもの。押した人は、今見えている絵の上で選ぶ。
  private camera = new PerspectiveCamera();
  private size: Size = { width: 0, height: 0 };
  private badges: readonly Badge[] = [];
  private readonly caster = new Raycaster();
  // 町の上にあるマウスの場所。なければ undefined。
  private mouse: Spot | undefined;
  // マウスを重ねている人と、それを調べた時刻。
  private hovered: { readonly memberId: MemberId | null; readonly at: number } | undefined;
  private tapped: Naming["tapped"];
  // 自分の目線で見ている間の、自分の足元。この間は、自分の姿・足元の輪・名前の札を出さない。上から見ている間は undefined。
  within: Vector3 | undefined;

  // cut は、eye から見た点 at が、丘に開けた穴の中にあって描かれていないか（client/src/town3d-world/cutaway.ts）。
  constructor(parent: HTMLElement, canvas: HTMLCanvasElement, scene: Scene, town: TownConnection, private readonly cut: (eye: Vector3, at: Vector3) => boolean = () => false) {
    this.town = town;
    this.scene = scene;
    this.layer = nameplateLayer(parent);
    this.root.add(this.crowd.mesh, this.ring);
    scene.add(this.root);
    this.listen(canvas);
  }

  // strength は、住人に当たる光の強さ。
  shine(strength: number): void {
    this.crowd.brighten(Math.max(1, ENOUGH / strength));
  }

  // 全員を、今いるところに置く。自分と違うマップにいる人（建物の中と外）は描かない。町を出た人は消す。
  // riders の人は、地図の上のマスではなく、船の上に置く。
  show(here: TownMap, now: number, riders: Riders = new Map()): void {
    const { members, you } = this.town;
    for (const [memberId, { plate, figure }] of this.people) {
      if (members.has(memberId)) continue;
      plate.element.remove();
      if (figure) this.crowd.remove(figure);
      this.people.delete(memberId);
    }
    const seconds = Math.min(0.1, Math.max(0, now - (this.shownAt ?? now)) / 1000);
    // サーバーの時計に合わせ直して時刻が戻ったら、タップした時刻も同じだけ戻す。戻さないと、名前が 4 秒より長く残る。
    if (this.tapped !== undefined && this.shownAt !== undefined && now < this.shownAt) this.tapped = { ...this.tapped, at: this.tapped.at + now - this.shownAt };
    this.shownAt = now;
    const waiting: MemberId[] = [];
    for (const presence of members.values()) {
      const person = this.people.get(presence.memberId) ?? this.meet(presence);
      const { map, motion } = settle(this.town.layout, presence, now), aboard = riders.get(presence.memberId);
      if (map !== here.id || aboard === null || (this.within !== undefined && presence.memberId === you)) {
        if (person.here && person.figure) this.crowd.hide(person.figure);
        person.here = false;
        continue;
      }
      this.move(person, map, motion, now, seconds, aboard);
      if (!person.figure || person.look !== presence.look) waiting.push(presence.memberId);
      if (person.figure && this.touches(person.feet)) this.crowd.hide(person.figure);
      else if (person.figure) this.draw(person, now, seconds);
      person.plate.showName(presence.name);
      const { voice } = this.town;
      person.plate.showMic(voice && !presence.bot ? voice.speakers.some((s) => s.memberId === presence.memberId) : undefined);
    }
    // 組み立てには 1 人で数 ms かかる。大勢が一度に見えても画面が止まらないよう、1 フレームに 1 人だけ、自分から先に組み立てる。
    const next = waiting.find((memberId) => memberId === you) ?? waiting[0];
    const person = next && this.people.get(next);
    if (person) {
      if (person.figure) this.crowd.remove(person.figure);
      person.look = members.get(next)?.look;
      person.figure = build(person.look ? appearance(decodeLook(person.look)) : lookOf(next));
      this.crowd.add(person.figure);
      // なじませる前の姿勢がないので、はじめから今の姿勢にする。
      person.gaitSeconds = GAIT_SECONDS;
      if (this.touches(person.feet)) this.crowd.hide(person.figure);
      else this.draw(person, now, 0);
    }
    const me = you === null ? undefined : this.people.get(you);
    this.ring.visible = me !== undefined && this.within === undefined;
    if (me === undefined) return;
    // 石段では、輪が段に埋まらないように、坂に沿わせて段の角より上に置く。
    const slope = here.id === OUTDOOR.id ? slopeAt(me.feet.x, me.feet.z) : 0;
    this.ring.position.copy(me.feet).setY(me.feet.y + (slope === 0 ? 0.5 : 2.5));
    this.ring.rotation.x = slope;
  }

  private touches(feet: Vector3): boolean {
    return this.within !== undefined && Math.hypot(feet.x - this.within.x, feet.z - this.within.z) < TOUCHING;
  }

  // 名前の札を、頭の上に置く。カメラを置いたあとに呼ぶ。size は町の canvas の CSS の大きさ。
  label(camera: PerspectiveCamera, size: Size): void {
    const { above } = this, { you, said } = this.town, { width, height } = size;
    const badges: Badge[] = [];
    // マウスを重ねた人のほかの、重なる順。押したところの人も、この見えている順で選ぶ。
    const levelFor = (memberId: MemberId, hovered: MemberId | null) => levelOf(memberId, { you, hovered, tapped: this.tapped, said }, this.shownAt ?? 0);
    for (const [memberId, person] of this.people) {
      person.head = null;
      above.copy(person.feet).setY(person.feet.y + (person.figure?.top ?? USUAL_TOP) + PLATE_GAP);
      const distance = above.distanceTo(camera.position);
      above.project(camera);
      // z が 1 より大きい点は、カメラの後ろにある。大きさが 0 のあいだ（隠れているときなど）は、場所が決まらない。
      if (person.here && above.z < 1 && width > 0 && height > 0) {
        const x = ((above.x + 1) / 2) * width, y = ((1 - above.y) / 2) * height;
        person.head = { x, y, top: y - NAMEPLATE_HEIGHT, onScreen: x >= 0 && x <= width && y >= 0 && y <= height };
      }
      person.near = camera.far - distance;
      if (!person.head?.onScreen) continue;
      const { x, y } = person.head, center = { memberId, x, y: y - NAMEPLATE_HEIGHT / 2, order: levelFor(memberId, null) * camera.far + person.near };
      // ほかの人は、名前を出している間も、アイコンの丸だけを押したと見る。名前の下に隠れた隣の人へも、マウスを動かせば移れる。
      badges.push(memberId === you
        ? { ...center, width: person.plate.width, radius: NAMEPLATE_HEIGHT / 2 }
        : { ...center, width: ICON_SIZE, radius: ICON_SIZE / 2 });
    }
    this.camera = camera;
    this.size = size;
    this.badges = badges;
    // だれの上かを調べるには、人と町の形をひととおり見るので、毎フレームは調べない。つなぎ直すと、時計は戻ることがある。
    const now = this.shownAt ?? 0;
    if (this.mouse === undefined) this.hovered = undefined;
    else if (this.hovered === undefined || Math.abs(now - this.hovered.at) >= HOVER_MS) this.hovered = { memberId: this.seenAt(this.mouse), at: now };
    const hovered = this.hovered?.memberId ?? null;
    for (const [memberId, { head, near, plate }] of this.people) {
      if (!head?.onScreen) {
        plate.hide();
        continue;
      }
      const level = levelFor(memberId, hovered);
      plate.place(head.x, head.y, Math.round(level * camera.far + near), level !== LEVEL.icon);
    }
  }

  // 町の canvas のここに見えている、ほかの人。いなければ（自分のときも）null。ここを押したときは、歩かずに名前を出す。
  at({ offsetX, offsetY }: MouseEvent): MemberId | null {
    const memberId = this.seenAt({ x: offsetX, y: offsetY });
    return memberId === this.town.you ? null : memberId;
  }

  // 頭の上に吹き出しやスタンプを出すときの、その人の頭の位置。label のあとに読む。
  // 町にいない人・自分と違うマップにいる人・カメラの後ろにいる人は null。町の画面の大きさが 0 のあいだは、全員 null。
  headOf(memberId: MemberId): Head | null {
    return this.people.get(memberId)?.head ?? null;
  }

  // 確かめるスクリプト（scripts/check-town3d.ts）が読む、同じマップにいる人の姿と札。
  drawn() {
    return [...this.people].filter(([, { here }]) => here).map(([memberId, { plate, figure, look, gait, facing, head, feet }]) => ({
      memberId, look, gait, facing, head,
      // 足元の場所（3D の町の点）。
      feet: feet.toArray(),
      // 足の振り（ラジアン）。まだ組み立てていなければ null。
      leg: figure?.joints.legL.rotation.x ?? null,
      plate: plate.drawn(),
    }));
  }

  // マウスを重ねている人と、タップした人を覚える。
  private listen(canvas: HTMLCanvasElement): void {
    // 人の上に置いた指でも、なぞればジョイスティックで歩ける（client/src/stick.ts）。倒さずに離したときだけ、タップと見る。
    let press: (Spot & { readonly pointerId: number; readonly memberId: MemberId }) | undefined;
    canvas.addEventListener("pointerdown", event => {
      const memberId = event.pointerType === "mouse" ? null : this.at(event);
      if (memberId !== null) press = { pointerId: event.pointerId, memberId, x: event.offsetX, y: event.offsetY };
    });
    canvas.addEventListener("pointermove", event => {
      if (event.pointerType === "mouse") this.mouse = { x: event.offsetX, y: event.offsetY };
      else if (press?.pointerId === event.pointerId && stickDirection(event.offsetX - press.x, event.offsetY - press.y)) press = undefined;
    });
    canvas.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") this.mouse = undefined; });
    canvas.addEventListener("pointercancel", event => { if (press?.pointerId === event.pointerId) press = undefined; });
    canvas.addEventListener("pointerup", event => {
      if (press?.pointerId !== event.pointerId) return;
      this.tapped = { memberId: press.memberId, at: this.shownAt ?? 0 };
      press = undefined;
    });
  }

  // 画面のこの場所に見えている人（自分も含む）。
  private seenAt({ x, y }: Spot): MemberId | null {
    // 掲示板に寄っている間は、だれも見えていない。
    if (!this.root.visible) return null;
    const { caster, camera, size, crowd, scene } = this;
    // 札とアイコンは HTML で重ねているので、どの体よりも手前に見える。
    const badge = badgeAt(this.badges, x, y);
    if (badge !== null) return badge;
    // だれも映っていない（画面の大きさが 0 のあいだも）。
    if (this.badges.length === 0) return null;
    caster.far = Infinity;
    // 自分の目線だけで描く面にも隠れる。
    caster.layers.mask = camera.layers.mask;
    caster.setFromCamera(new Vector2((x / size.width) * 2 - 1, 1 - (y / size.height) * 2), camera);
    const hit = crowd.at(caster);
    if (hit === null) return null;
    // 建物・壁・掲示板に隠れた体は、見えていないので選ばない。透かしている物の向こうは見える。
    // 木や街灯（InstancedMesh）は見ない。映るものだけを詰め直す（client/src/town3d-world/scatter.ts）ので、three.js が覚えている囲む球と合わない。
    const solid: Mesh[] = [];
    scene.traverseVisible(thing => {
      if (thing instanceof Mesh && !(thing instanceof InstancedMesh) && thing !== crowd.mesh && !(thing.material as Material).transparent) solid.push(thing);
    });
    caster.far = hit.distance;
    if (caster.intersectObjects(solid, false).some(({ point }) => !this.cut(camera.position, point))) return null;
    return [...this.people].find(([, { figure }]) => figure === hit.figure)?.[0] ?? null;
  }

  private meet({ memberId }: Presence): Person {
    const person: Person = {
      plate: new Nameplate(this.layer, memberId, memberId === this.town.you),
      seed: dice(memberId)() * 100,
      figure: undefined,
      here: false,
      feet: new Vector3(),
      facing: 0,
      heading: 0,
      gait: "idle",
      gaitSeconds: GAIT_SECONDS,
      head: null,
      near: 0,
    };
    this.people.set(memberId, person);
    return person;
  }

  // 位置と、向きと、歩いているかを、道と時刻から決める。
  private move(person: Person, map: MapId, motion: Motion, now: number, seconds: number, aboard: Aboard | undefined): void {
    const { point, next } = locate(motion, now);
    person.feet.copy(aboard?.feet ?? feetAt(map, point));
    person.heading = aboard?.heading ?? headingOf(motion, next) ?? person.heading;
    // 同じマップに現れた人は、はじめから進む向きを向かせる。
    person.facing = person.here ? turnToward(person.facing, person.heading, Math.min(1, seconds * TURN_SPEED)) : person.heading;
    person.here = true;
    const gait = next < motion.path.length || aboard?.heading !== undefined ? "walk" : "idle";
    person.gaitSeconds = gait === person.gait ? person.gaitSeconds + seconds : 0;
    person.gait = gait;
  }

  private draw({ figure, feet, facing, gait, gaitSeconds, seed }: Person, now: number, seconds: number): void {
    if (!figure) return;
    figure.root.position.copy(feet);
    figure.root.rotation.y = facing;
    // 切り替えてから GAIT_SECONDS たつまでは、残りの時間で新しい姿勢に着くように、少しずつ近づける。
    const left = GAIT_SECONDS - gaitSeconds;
    const reach = left <= 0 ? 1 : seconds / (left + seconds);
    pose(figure.joints, gait, this.calm.matches ? CALM_SECONDS : now / 1000, seed, reach);
    this.crowd.place(figure);
  }
}
