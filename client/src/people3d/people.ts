import {
  type MemberId,
  type Motion,
  type Presence,
  type TownMap,
  WORLD_SCALE,
  locate,
  roleHex,
  settle,
} from "@nutmeg/shared";
import { Group, Mesh, MeshBasicMaterial, type PerspectiveCamera, RingGeometry, type Scene, Vector3 } from "three";
import type { TownConnection } from "../connection";
import type { Size } from "../framing";
import { VOXELS, worldOf } from "../view3d";
import { Crowd } from "./crowd";
import { dice, lookOf } from "./look";
import { type Gait, pose } from "./motion";
import { NAMEPLATE_HEIGHT, Nameplate, nameplateLayer } from "./nameplate";
import { type Figure, build } from "./rig";

// 3D の町にいる人（ボットを含む）。ボクセルの住人と、頭の上の名前の札と、自分の足元の輪を描く。
// 毎フレーム、show（人を動かす）→ カメラを置く → label（札を頭の上に置く）の順に呼ぶ（client/src/town3d.ts）。

// 向きを変える速さ（1 秒あたり、残りの角度の何倍を詰めるか）。
const TURN_SPEED = 14;
// 歩く動きと待機の動きを切り替えるときに、前の姿勢から移る時間（秒）。
const GAIT_SECONDS = 0.12;
// 頭のいちばん高いところと、札の間（ボクセル）。カメラは斜め上から見下ろすので、頭の奥の縁や帽子のつばは、頭の真ん中より上に映る。その分を空ける。
const PLATE_GAP = 5;
// まだ組み立てていない人の背（ボクセル）。
const USUAL_TOP = WORLD_SCALE.personTiles * VOXELS;
// 端末で動きを減らす設定にしているときは、手足を動かさず、この時刻（秒）の姿勢で止める（見本と同じ）。
const CALM_SECONDS = 2;

// 画面の上の、頭の位置（CSS px。町の canvas の左上が 0,0）。
export type Head = {
  // 頭のすぐ上（名前の札の下の端の真ん中）。
  readonly x: number;
  readonly y: number;
  // 名前の札の上の端。吹き出しとスタンプは、ここから上に積む。
  readonly top: number;
  // 頭が画面の中にあるか。外なら、名前の札は出していない。
  readonly onScreen: boolean;
};

// 自分が船に乗っている間の、足元の場所と、歩いて降りる向き（甲板に立っている間は undefined）。client/src/display3d/arrival.ts が決める。
export type Aboard = { readonly feet: Vector3; readonly heading: number | undefined };

type Person = {
  readonly plate: Nameplate;
  readonly seed: number;
  // 住人の形。初めて同じマップに来たときに組み立てる。
  figure: Figure | undefined;
  // 自分と同じマップにいるか。
  here: boolean;
  readonly feet: Vector3;
  // 今の向きと、向きたい向き（真上から見て、南を向くと 0、東を向くと 90 度。ラジアン）。
  facing: number;
  heading: number;
  gait: Gait;
  gaitSeconds: number;
  head: Head | null;
};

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

export class People {
  // 住人と、自分の足元の輪。掲示板に寄っている間は、まとめて隠す（client/src/display3d/display.ts）。
  readonly root = new Group();
  private readonly town: TownConnection;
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

  constructor(parent: HTMLElement, scene: Scene, town: TownConnection) {
    this.town = town;
    this.layer = nameplateLayer(parent);
    this.root.add(this.crowd.mesh, this.ring);
    scene.add(this.root);
  }

  // 全員を、今いるところに置く。自分と違うマップにいる人（建物の中と外）は描かない。町を出た人は消す。
  // aboard を渡すと、自分だけは船の上に置く。
  show(here: TownMap, now: number, aboard: Aboard | null = null): void {
    const { members, you } = this.town;
    for (const [memberId, { plate, figure }] of this.people) {
      if (members.has(memberId)) continue;
      plate.element.remove();
      if (figure) this.crowd.remove(figure);
      this.people.delete(memberId);
    }
    const seconds = Math.min(0.1, Math.max(0, now - (this.shownAt ?? now)) / 1000);
    this.shownAt = now;
    const waiting: MemberId[] = [];
    for (const presence of members.values()) {
      const person = this.people.get(presence.memberId) ?? this.meet(presence);
      const { map, motion } = settle(this.town.layout, presence, now);
      if (map !== here.id) {
        if (person.here && person.figure) this.crowd.hide(person.figure);
        person.here = false;
        continue;
      }
      this.move(person, motion, now, seconds, presence.memberId === you ? aboard : null);
      if (person.figure) this.draw(person, now, seconds);
      else waiting.push(presence.memberId);
      person.plate.showName(presence.name);
      const { voice } = this.town;
      person.plate.showMic(voice && !presence.bot ? voice.speakers.some((s) => s.memberId === presence.memberId) : undefined);
    }
    // 組み立てには 1 人で数 ms かかる。大勢が一度に見えても画面が止まらないよう、1 フレームに 1 人だけ、自分から先に組み立てる。
    const next = waiting.find((memberId) => memberId === you) ?? waiting[0];
    const person = next && this.people.get(next);
    if (person) {
      person.figure = build(lookOf(next));
      this.crowd.add(person.figure);
      // なじませる前の姿勢がないので、はじめから今の姿勢にする。
      person.gaitSeconds = GAIT_SECONDS;
      this.draw(person, now, 0);
    }
    const me = you === null ? undefined : this.people.get(you);
    this.ring.visible = me !== undefined;
    if (me) this.ring.position.copy(me.feet).setY(me.feet.y + 0.5);
  }

  // 名前の札を、頭の上に置く。カメラを置いたあとに呼ぶ。size は町の canvas の CSS の大きさ。
  label(camera: PerspectiveCamera, { width, height }: Size): void {
    const { above } = this;
    for (const person of this.people.values()) {
      person.head = null;
      above.copy(person.feet).setY(person.feet.y + (person.figure?.top ?? USUAL_TOP) + PLATE_GAP);
      const distance = above.distanceTo(camera.position);
      above.project(camera);
      // z が 1 より大きい点は、カメラの後ろにある。大きさが 0 のあいだ（隠れているときなど）は、場所が決まらない。
      if (person.here && above.z < 1 && width > 0 && height > 0) {
        const x = ((above.x + 1) / 2) * width, y = ((1 - above.y) / 2) * height;
        person.head = { x, y, top: y - NAMEPLATE_HEIGHT, onScreen: x >= 0 && x <= width && y >= 0 && y <= height };
      }
      if (person.head?.onScreen) person.plate.place(person.head.x, person.head.y, Math.round(camera.far - distance));
      else person.plate.hide();
    }
  }

  // 頭の上に吹き出しやスタンプを出すときの、その人の頭の位置。label のあとに読む。
  // 町にいない人・自分と違うマップにいる人・カメラの後ろにいる人は null。町の画面の大きさが 0 のあいだは、全員 null。
  headOf(memberId: MemberId): Head | null {
    return this.people.get(memberId)?.head ?? null;
  }

  // 確かめるスクリプト（scripts/check-town3d.ts）が読む、同じマップにいる人の姿と札。
  drawn() {
    return [...this.people].filter(([, { here }]) => here).map(([memberId, { plate, figure, gait, facing, head }]) => ({
      memberId, gait, facing, head,
      // 足の振り（ラジアン）。まだ組み立てていなければ null。
      leg: figure?.joints.legL.rotation.x ?? null,
      plate: plate.drawn(),
    }));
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
    };
    this.people.set(memberId, person);
    return person;
  }

  // 位置と、向きと、歩いているかを、道と時刻から決める。
  private move(person: Person, motion: Motion, now: number, seconds: number, aboard: Aboard | null): void {
    const { point, next } = locate(motion, now);
    person.feet.copy(aboard?.feet ?? worldOf(point));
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
