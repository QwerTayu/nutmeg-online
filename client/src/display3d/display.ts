import { OUTDOOR, type Placed, TOWN, type TownMap } from "@nutmeg/shared";
import { type Group, type PerspectiveCamera, Raycaster, type Scene, Vector2, Vector3 } from "three";
import type { TownConnection } from "../connection";
import type { Covered, Size } from "../framing";
import type { People, Riders } from "../people3d/people";
import type { TownWorld } from "../town3d-world/world";
import { ShipArrival } from "./arrival";
import { BelfrySign } from "./belfry-sign";
import { DoorFade } from "./door-fade";
import { NewsBoard } from "./news-board";
import { TalkLayer } from "./talk";

// 3D の町の表示物: 吹き出しとスタンプ・広場の速報の掲示板・鐘楼の札・船で着くところ・扉の明暗。
// client/src/town3d.ts は、これを 1 つ作り、毎フレーム sail（人を動かす前）と show（名前の札を置いたあと）を呼ぶ。

export class Display3D {
  private readonly talk: TalkLayer;
  private readonly news = new NewsBoard();
  // 町に立っている掲示板（client/src/town3d-world/）。文字の面だけを、ここで付ける。
  private readonly board: Group;
  private readonly sign: BelfrySign;
  private readonly arrival: ShipArrival;
  private readonly fade: DoorFade;
  private readonly caster = new Raycaster();
  // 掲示板をなぞっている指（マウス）と、前に読んだ高さ。
  private drag: { readonly pointerId: number; readonly y: number } | undefined;
  // 自分のいるところを描き始めたか。
  private started = false;

  constructor(
    parent: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    scene: Scene,
    private readonly camera: PerspectiveCamera,
    private readonly town: TownConnection,
    private readonly people: People,
    world: TownWorld,
  ) {
    this.talk = new TalkLayer(parent, town, people);
    this.sign = new BelfrySign(scene, TOWN.structures.tower);
    this.arrival = new ShipArrival(town, world);
    // 幕は、吹き出しと名前の札の上に掛ける。
    this.fade = new DoorFade(parent);
    this.board = world.board;
    this.board.add(this.news.face);
    this.listen();
    this.report(world);
  }

  // 港の船を動かし、船で着く途中の人たち（自分も含む）を返す。
  sail(me: Placed | undefined, now: number): Riders {
    this.started ||= me !== undefined;
    return this.arrival.sail(me, now);
  }

  // 船から降りるまで。この間は歩けない。
  get sailing(): boolean {
    return this.arrival.sailing;
  }

  // 扉をくぐって、別のマップを描き始めたとき。
  enter(): void {
    this.fade.play();
  }

  show(here: TownMap, size: Size, covered: Covered, now: number): void {
    const outdoor = here.id === OUTDOOR.id;
    this.board.visible = outdoor;
    this.news.show(this.town.news);
    this.sign.show(this.started ? this.town.facility : undefined, outdoor, this.camera);
    this.talk.show(size, covered, now);
  }

  // 掲示板の文字の上か（手前に立っている人の上は除く）。ここを押したときは、歩かずに文を送る。
  holds(event: MouseEvent): boolean {
    if (!this.board.visible) return false;
    const { clientX, clientY } = event;
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    this.caster.setFromCamera(new Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2), this.camera);
    return this.news.holds(this.caster) && this.people.at(event) === null;
  }

  private listen(): void {
    const { canvas } = this;
    canvas.addEventListener("pointerdown", event => {
      if (event.button !== 0 || this.drag !== undefined || !this.holds(event)) return;
      canvas.setPointerCapture(event.pointerId);
      this.drag = { pointerId: event.pointerId, y: event.clientY };
    });
    // 上になぞると文が上に流れ、古い速報が下から出てくる。
    canvas.addEventListener("pointermove", event => {
      if (this.drag?.pointerId !== event.pointerId) return;
      this.news.scrollBy(this.drag.y - event.clientY);
      this.drag = { pointerId: event.pointerId, y: event.clientY };
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      canvas.addEventListener(type, event => { if (this.drag?.pointerId === event.pointerId) this.drag = undefined; });
    }
    canvas.addEventListener("wheel", event => { if (this.holds(event)) this.news.scrollBy(event.deltaY); }, { passive: true });
  }

  // 確かめるスクリプト（scripts/check-town3d.ts）が読む、出ているもの。開発中だけ置く。
  private report(world: TownWorld): void {
    // 中身ごと、本番の組み立てから抜く。
    if (!import.meta.env.DEV) return;
    // 3D の町の点が、ページのどこ（CSS px）に描かれているか。
    const onScreen = (point: Vector3) => {
      const { x, y } = point.project(this.camera), { left, top, width, height } = this.canvas.getBoundingClientRect();
      return { x: left + ((x + 1) / 2) * width, y: top + ((1 - y) / 2) * height };
    };
    // 自分が船で着く途中の、船の真ん中。2D の町（client/src/town-scene.ts）と同じ形で、降りたら null。
    const arrivalOnScreen = () => (this.arrival.sailing ? { ship: onScreen(world.onDeck(0, 0)), landed: false } : null);
    const display3d = {
      talks: () => this.talk.drawn(),
      avoided: () => this.talk.avoided(),
      news: () => (this.board.visible ? this.news.drawn() : null),
      // 掲示板の文字の面の、4 つの角（左上・右上・左下・右下）。
      board: () => [[-31, 17], [31, 17], [-31, -17], [31, -17]].map(([x, y]) => onScreen(this.news.face.localToWorld(new Vector3(x, y, 0)))),
      facility: () => this.sign.drawn(),
      // 町に入り、船で来たなら降り終えて、歩けるようになったか。
      canWalk: () => this.started && !this.arrival.sailing,
      // この画面で見せている（見せ終えた）、いちばん新しい航海。
      voyage: () => this.town.harbor.voyage,
    };
    Object.assign(window, { arrivalOnScreen, display3d });
  }
}
