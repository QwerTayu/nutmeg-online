import type { TownScreen } from "../town-screen";
import { TAIL } from "./talk-layout";
import { STAMPS, OUTDOOR, type Placed, STEP_MS, TOWN, type TownMap } from "@nutmeg/shared";
import { type Group, type PerspectiveCamera, Raycaster, type Scene, Vector2, Vector3 } from "three";
import type { TownConnection } from "../connection";
import type { Covered, Size } from "../framing";
import type { People, Riders } from "../people3d/people";
import { deviceRatio } from "../scale";
import type { TownWorld } from "../town3d-world/world";
import type { Pose } from "../view3d";
import { FACE_VOXELS } from "../voxel/news";
import { ShipArrival } from "./arrival";
import { BelfrySign } from "./belfry-sign";
import { boardPose, boardWidth, poseBetween } from "./board-pose";
import { CloseUp } from "./close-up";
import { DoorFade } from "./door-fade";
import { LIFT, NewsBoard } from "./news-board";
import { TalkLayer } from "./talk";

// 3D の町の表示物: 吹き出しとスタンプ・広場の速報の掲示板・鐘楼の札・船で着くところ・扉の明暗。
// client/src/town3d.ts は、これを 1 つ作り、毎フレーム sail（人を動かす前）・view（カメラを置くとき）・show（名前の札を置いたあと）を呼ぶ。

// 押してからこの長さ（CSS px）より動かしたら、なぞったと見る。それまでは文を送らず、そのまま離したら、押したと見る。
const SLOP = 8;
// 寄る割合がこれを超えたら、人・名前の札・吹き出しを消す。板の前に立つ人の中を、カメラが通らないようにする。
const ALONE = 0.2;

export class Display3D {
  private readonly talk: TalkLayer;
  private readonly news = new NewsBoard();
  // 町に立っている掲示板（client/src/town3d-world/）。文字の面だけを、ここで付ける。
  private readonly board: Group;
  private readonly sign: BelfrySign;
  private readonly arrival: ShipArrival;
  private readonly fade: DoorFade;
  private readonly caster = new Raycaster();
  // 掲示板に寄っているか。
  private readonly closeUp: CloseUp;
  // 寄ったときに見る、文字の面の真ん中。
  private readonly center: Vector3;
  // 「戻る」の場所。上と下の欄を測り直したとき（covered が替わる）に、一緒に測り直す。
  private corner: { readonly covered: Covered; readonly back: { readonly right: number; readonly top: number } | undefined } | undefined;
  // 掲示板を押している指（マウス）。onFace は文字の上を押したか、y は前に読んだ高さ、moved はなぞったか、before は押す前にフォーカスがあったところ。
  private press: { readonly pointerId: number; readonly onFace: boolean; readonly x0: number; readonly y0: number; y: number; moved: boolean; readonly before: HTMLElement | undefined } | undefined;
  // なぞらずに離した press。このあとに来る click で、寄るか戻る。
  private tapped: Display3D["press"];
  // 見晴らし台にいるか。掲示板は見えていても、寄れない。
  private aloft = false;
  // 自分の目線で見ているか。板が画面いっぱいに見えることがあるので、板の上をなぞっても、歩くか見回すかにする。短く押したときだけ寄る。
  eyes = false;
  // 自分の目線に寄った割合（0〜1）。鐘楼の札の大きさに使う。
  eyesShare = 0;
  // 掲示板に寄った割合（view が決める）。
  approach = 0;
  // 自分のいるところを描き始めたか。
  private started = false;

  constructor(
    private readonly parent: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    scene: Scene,
    private readonly camera: PerspectiveCamera,
    private readonly town: TownConnection,
    private readonly people: People,
    private readonly world: TownWorld,
  ) {
    this.talk = new TalkLayer(parent, town, people);
    this.sign = new BelfrySign(scene, TOWN.structures.tower);
    this.arrival = new ShipArrival(town, world);
    // 幕は、吹き出しと名前の札の上に掛ける。
    this.fade = new DoorFade(parent);
    this.board = world.board;
    this.board.add(this.news.face);
    this.center = this.news.face.getWorldPosition(new Vector3()).add(new Vector3(0, 0, LIFT));
    this.closeUp = new CloseUp(() => this.news.leave());
    this.listen();
    this.report(world);
  }

  // 港の船を動かし、船で着く途中の人たち（自分も含む）を返す。open は、船の画面（client/loading/）が開いて、町が見えているか。
  sail(me: Placed | undefined, now: number, open: boolean): Riders {
    this.started ||= me !== undefined;
    return this.arrival.sail(me, now, open);
  }

  // 船から降りるまで。この間は歩けない。
  get sailing(): boolean {
    return this.arrival.sailing;
  }

  // 船が走っているか、掲示板に寄る・戻る途中か、掲示板を指でなぞっているか。
  get moving(): boolean {
    return this.arrival.underway || !(this.closeUp.settled || this.closeUp.arrived) || this.press !== undefined;
  }

  // 掲示板に寄っているか（寄る途中も含む）。この間は歩けず、自分を隠す建物も半透明にしない。
  get reading(): boolean {
    return this.closeUp.open;
  }
  // 寄り終えて、カメラが止まっているか。
  get still(): boolean {
    return this.closeUp.arrived;
  }

  // 扉をくぐって、別のマップを描き始めたとき。
  enter(): void {
    this.closeUp.drop();
    this.fade.play();
  }

  // 見晴らし台にいる間、show の代わりに毎フレーム呼ぶ。届いた速報は、町から見るときと同じく掲示板に出す。
  // 見晴らし台からは掲示板に寄れない。押している途中でつなぎ直した場合も取り消す。
  overlook(): void {
    this.press = this.tapped = undefined;
    this.closeUp.drop();
    this.news.putAway();
    this.news.show(this.town.news);
    this.board.visible = this.aloft = true;
    this.sign.show(undefined, false, this.camera);
    this.people.root.visible = false;
  }

  // カメラの置き方。follow は人を追う置き方で、掲示板に寄っていなければ、そのまま返す。
  // 毎フレーム、follow と寄った割合から決め直すので、途中で画面の大きさや自分の場所が変わっても、おかしな所に残らない。
  view(follow: Pose, size: Size, covered: Covered, seconds: number): Pose {
    const { closeUp, news, parent, people } = this, share = closeUp.advance(seconds), alone = share > ALONE;
    this.approach = share;
    people.root.visible = !alone;
    parent.toggleAttribute("data-alone", alone);
    if (share === 0) {
      news.putAway();
      return follow;
    }
    // 戻る途中に大きさが変わったら、ボタンはもう出ていないので、よけない。
    if (this.corner?.covered !== covered || (closeUp.open && this.corner.back === undefined)) this.corner = { covered, back: closeUp.open ? closeUp.backCorner(this.canvas.getBoundingClientRect()) : undefined };
    const faceCss = boardWidth(size, covered, this.corner.back);
    news.approach(share, faceCss, deviceRatio());
    return poseBetween(follow, boardPose(this.center, faceCss, size.height), share);
  }

  show(here: TownMap, size: Size, covered: Covered, now: number): void {
    const outdoor = here.id === OUTDOOR.id;
    this.aloft = false;
    this.board.visible = outdoor;
    this.news.show(this.town.news);
    this.sign.show(this.started ? this.town.facility : undefined, outdoor, this.camera, this.eyesShare, size.height);
    this.talk.show(size, covered, now);
  }

  // ここを押しても歩かないか。掲示板の文字の上と、掲示板に寄っている間は、どこでも。
  // マウスでは、戻る途中も。カメラがまだ水平に近く、押したところの地面が、見えているよりずっと遠くになる。
  holds(event: PointerEvent): boolean {
    return this.closeUp.open || (event.pointerType !== "touch" && !this.closeUp.settled) || (!this.eyes && this.onFace(event));
  }

  // 掲示板の文字の上か。手前の建物に隠れているところと、手前に立っている人の上は、そちらを押したと見る。
  onFace(event: MouseEvent): boolean {
    if (!this.board.visible || this.aloft) return false;
    const { clientX, clientY } = event;
    const { left, top, width, height } = this.canvas.getBoundingClientRect();
    this.caster.setFromCamera(new Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2), this.camera);
    const at = this.news.hit(this.caster);
    return at !== undefined && !this.world.hidesBoard(this.camera.position, at) && this.people.at(event) === null;
  }

  private listen(): void {
    const { canvas } = this;
    canvas.addEventListener("pointerdown", event => {
      this.tapped = undefined;
      if (event.button !== 0 || this.press !== undefined) return;
      const onFace = this.onFace(event), { pointerId, clientX: x0, clientY: y0 } = event, { activeElement } = document;
      if (!onFace && !this.closeUp.open) return;
      canvas.setPointerCapture(pointerId);
      this.press = { pointerId, onFace, x0, y0, y: y0, moved: false, before: activeElement instanceof HTMLElement && activeElement !== document.body ? activeElement : undefined };
    });
    // 上になぞると文が上に流れ、古い速報が下から出てくる。
    canvas.addEventListener("pointermove", event => {
      const { press } = this;
      if (press?.pointerId !== event.pointerId) return;
      press.moved ||= Math.hypot(event.clientX - press.x0, event.clientY - press.y0) > SLOP;
      if (!press.moved) return;
      if (press.onFace && (this.closeUp.open || !this.eyes)) this.news.scrollBy(press.y - event.clientY);
      press.y = event.clientY;
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      canvas.addEventListener(type, event => {
        if (this.press?.pointerId !== event.pointerId) return;
        if (type === "pointerup" && !this.press.moved) this.tapped = this.press;
        this.press = undefined;
      });
    }
    // 掲示板を押すと寄り、寄っている間に板の外を押すと戻る。click で決めるのは、指を離したあとにブラウザが送る mousedown が、
    // 「戻る」に移したフォーカスを外すため。寄る途中では外を押しても戻らない（続けて 2 回押したときに、すぐ戻らないように）。
    canvas.addEventListener("click", () => {
      const { tapped, closeUp } = this;
      this.tapped = undefined;
      if (tapped === undefined) return;
      if (closeUp.arrived && !tapped.onFace) closeUp.leave();
      else if (tapped.onFace && this.board.visible && this.started && !this.sailing) closeUp.enter(tapped.before);
    });
    canvas.addEventListener("wheel", event => { if (this.onFace(event)) this.news.scrollBy(event.deltaY); }, { passive: true });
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
      board: () => [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x = 0, y = 0]) => onScreen(this.news.face.localToWorld(new Vector3((x * FACE_VOXELS.width) / 2, (y * FACE_VOXELS.height) / 2, LIFT)))),
      // 掲示板に寄っているか。still は、寄り終えてカメラが止まっているか。
      closeUp: () => ({ reading: this.reading, still: this.still, people: this.people.root.visible }),
      facility: () => this.sign.drawn(),
      // 町に入り、船で来たなら降り終えて、歩けるようになったか。
      canWalk: () => this.started && !this.arrival.sailing,
      // この画面で見せている（見せ終えた）、いちばん新しい航海。
      voyage: () => this.town.harbor.voyage,
      // 船で着く自分の船が、港に泊まる時刻。
      mooredAt: () => this.town.harbor.landedAt - STEP_MS,
    };
    const avatarsOnScreen: TownScreen["avatarsOnScreen"] = () => {
      if (!this.people.root.visible) return [];
      const talks = new Map(display3d.talks().map(t => [t.memberId, t]));
      const rect = this.canvas.getBoundingClientRect();
      return this.people.drawn().filter(person => person.leg !== null).map(({ memberId, feet, head, plate }) => {
        const body = onScreen(new Vector3().fromArray(feet));
        const { bubble, stamp } = talks.get(memberId) ?? {};
        return {
          memberId, body, name: plate?.name ?? "", hasIcon: plate?.hasIcon ?? false, mic: plate?.mic?.color ?? null,
          headX: head ? rect.left + head.x : body.x,
          radius: head ? body.y - (rect.top + head.y) : 0,
          bubble: bubble ? {
            text: bubble.text, top: bubble.top, left: bubble.left, right: bubble.right,
            x: bubble.left + bubble.tail, y: bubble.bottom + TAIL,
          } : null,
          stamp: stamp ? {
            stampId: stamp.stampId, emoji: STAMPS[stamp.stampId].emoji, hasImage: stamp.hasImage,
            x: (stamp.left + stamp.right) / 2, y: stamp.bottom,
          } : null,
        };
      });
    };
    const bounds = (points: { x: number; y: number }[]) => {
      const xs = points.map(p => p.x), ys = points.map(p => p.y);
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    const plazaOnScreen: TownScreen["plazaOnScreen"] = () => {
      const sign = display3d.facility(), news = display3d.news();
      if (!news) return null;
      return {
        facility: sign && { label: sign.label, bar: sign.bar, ...bounds(sign.corners(this.camera).map(onScreen)) },
        monitor: { text: news.rows.join("\n"), scroll: news.scroll, ...bounds(display3d.board()) },
      };
    };
    Object.assign(window, { arrivalOnScreen, display3d, avatarsOnScreen, plazaOnScreen });
  }
}
