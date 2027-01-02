import {
  OUTDOOR,
  type Placed,
  type Tile,
  type Town,
  type TownMap,
  mapOf,
  positionAt,
  regionAt,
  roleHex,
  routePoint,
  settle,
  walk,
  walkEndsAt,
} from "@nutmeg/shared";
import {
  Color,
  DataTexture,
  DirectionalLight,
  Fog,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  type Object3D,
  BatchedMesh,
  InstancedMesh,
  type Material,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  SRGBColorSpace,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { TownConnection } from "./connection";
import { Daylight, NOON, askedTime, hazeOf } from "./daylight";
import { element } from "./element";
import { Display3D } from "./display3d/display";
import { Eyes, SPIN_SPEED, eyesTime, fovAt, nearOf, sharpness, yawFromDoor } from "./eyes3d/eyes";
import { Horizon } from "./eyes3d/horizon";
import { listenForLook } from "./eyes3d/look";
import { EyesSwitch } from "./eyes3d/switch";
import { type Covered, type Size, coveredByBars } from "./framing";
import { groundColors, groundPixels } from "./ground3d";
import { angleOf } from "./heading";
import { type WalkKeys, keyPath, listenForWalk, tapPath } from "./keys";
import { tapTarget } from "./maps";
import { type Loading, PROGRESS } from "./loading";
import { Minimap } from "./minimap-view";
import { MOVING, Pace, STILL } from "./pace";
import { People } from "./people3d/people";
import { controls, upstairs } from "./lookout3d/controls";
import { lookout, prepareScenery } from "./lookout3d/lookout";
import { type View } from "./lookout3d/turn";
import { BUILD_LIMIT, Rooms } from "./rooms3d/indoors";
import { deviceRatio } from "./scale";
import { TURN_EVERY_MS, headingFrom, offerHint } from "./stick";
import { EYES_LAYER } from "./town3d-world/scatter";
import { type Groundwork, TownWorld } from "./town3d-world/world";
import { ELEVATION, FOCUS_HEIGHT, FOV, TURN, VOXELS, cameraDistance, cameraOffset, fogRange, groundAtScreen, tileAtScreen, tileAtWorld, turnStep } from "./view3d";
import { roomRelief, feetAt } from "./town3d-world/relief";
import "./town3d.css";

// 町を three.js の 3D で描く画面。WebGL を作れない端末と、メニューで 2D を選んだ端末、URL に ?town3d=0 を付けたときは、代わりに Phaser の 2D の町を出す（client/src/main.ts）。
// 描くのは、屋外の町（town3d-world/）・建物の中（rooms3d/）・人（people3d/）・吹き出しや掲示板などの表示物（display3d/）。町の地面が届くまでは、マスごとの色の平らな面を出す。
// 歩けるマス・道の探し方・サーバーとの同期・扉の出入りは、Phaser の画面（client/src/town-scene.ts）と同じ関数を使う。

// 3D の canvas の細かさの上限（端末の px と CSS px の比）。見本と同じく 2 倍までにして、描く手間を抑える。
// 掲示板に寄って止まっている間だけは、字がにじまないように、端末の細かさのまま描く（fit）。
const MAX_PIXEL_RATIO = 2;
// 動きが止まってから、描く回数を減らすまでの時間（ms）。歩き終わりの足の動きと、続けて歩く間のすき間を、なめらかに見せる。
const SETTLE_MS = 500;
// 足元が、画面の端（1）からこの分だけ外にいる人までを、映っていると見る。頭や手が、足元より先に画面に入る。
const EDGE = 1.3;
// 回すボタンを押してから、新しい向きに着くまでの速さ（1 秒あたり、残りの角度の何倍を詰めるか）。
const TURN_SPEED = 8;

// 自分の目線で押したところが、地面からこれより高ければ（ボクセル）、地面ではなく壁や物を押したと見る。
const ABOVE_GROUND = 3;
// ただし、歩けるマスの上の、これより低い物は、そのマスを押したと見る。椅子と腰掛けの座面（高さ 13 まで）と、闘技場の客席の段。
const SEAT = 14;
// 扉は壁に埋まっている。押した点から、奥と手前へこれだけずらしたマスも、扉かを見る。
const DOOR_DEPTH = 8;

// 3D の町を描く renderer。WebGL2 を作れない端末（GPU を使わない設定のブラウザ、古い端末）では null。
// 描けるかは、町につなぐ前に、これを呼んで確かめる（client/src/main.ts）。
export function makeRenderer(): WebGLRenderer | null {
  try {
    return new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
}

// 町につなぐ前に、Worker に頼んでおくもの（client/src/main.ts）。
export { groundwork } from "./town3d-world/world";

export class Town3D {
  private readonly parent: HTMLElement;
  private readonly town: TownConnection;
  private readonly onFrame: () => void;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 4, 9000);
  // 屋外の海・建物・小物・光（client/src/town3d-world/）。
  private readonly world: TownWorld;
  // 時刻の光。替わったら、shine が町・部屋・見晴らし台に渡す。光だけは、開発中に URL の ?at= で時刻を決められる。
  private readonly daylight = new Daylight(import.meta.env.DEV ? askedTime(location.search) : undefined);
  private readonly hemi = new HemisphereLight();
  private readonly key = new DirectionalLight();
  // 屋外の空の色と、建物の中で部屋のまわりに見える色。
  private readonly sky = new Color();
  private readonly well = new Color(roleHex("surface-well"));
  // 屋外の霧。建物の中では外す（drawGround）。始まりと終わりは、カメラの距離に合わせる（aim）。
  private readonly fog = new Fog(0);
  private ground: Mesh<PlaneGeometry, MeshBasicMaterial> | undefined;
  private readonly people: People;
  // 建物の中（案内所・工房・酒場）の床・壁・家具。
  private readonly rooms: Rooms;
  // 吹き出し・掲示板・鐘楼の札・船で着くところ・扉の明暗（client/src/display3d/）。
  private readonly display: Display3D;
  // 自分がいるマップと、地面を描いたときの町（工房が建つと、町の地図が替わる）。
  private here: TownMap = OUTDOOR;
  // 扉をくぐったあと、まだ明るくしていないか。部屋ができていなければ、できるまで暗いまま待つ（client/src/rooms3d/indoors.ts）。
  private entering = false;
  private readonly builder: Groundwork["builder"];
  private scenery?: ReturnType<typeof prepareScenery>;
  private top: {
    since: number;
    ui: ReturnType<typeof controls>;
    view?: ReturnType<typeof lookout>;
    direction?: View;
  } | undefined;
  private drawnLayout: Town | undefined;
  // 回すボタンで決めた向き（45 度の何回分か）と、今見せている向き（ラジアン。決めた向きへ少しずつ近づける）。
  private turns = 0;
  private yaw = 0;
  // キーかジョイスティックで押している向き（画面の上で見た向き）。押していなければ undefined。回したら、地図の上の向きを引き直す。
  private held: Tile | undefined;
  // 自分の目線（client/src/eyes3d/）。上からの見え方と、横の向き（yaw）を分け合う。
  private readonly eyes = new Eyes();
  private readonly horizon: Horizon;
  private readonly eyesSwitch: EyesSwitch;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly keys: WalkKeys;
  // 見回せなくなっていたら、押している指を離したことにする（eyes3d/look.ts）。
  private readonly checkLook: () => void;
  // 矢印キーで回っている向き（右が 1、左が -1）。
  private spin = 0;
  // 自分の目線で、最後に送った地図の上の向きと、その時刻。見回して向きが変わったら、歩く向きも送り直す（steer）。
  private sent: Tile | undefined;
  private sentAt = -Infinity;
  // 後ろ向きか横向きに扉をくぐったか。押し直すまで歩かせない。扉に背を向けて出てくるので、続けると、また扉に入る。
  private parked = false;
  // 前のフレームで見ていた向き。
  private gaze = { yaw: 0, pitch: 0 };
  private hideEyesHint: (() => void) | undefined;
  private readonly caster = new Raycaster();
  // 自分の足元。
  private readonly feet = new Vector3();
  private lastFrame = performance.now();
  // この時刻（画面の更新の時刻）までは、多く描く。
  private busyUntil = 0;
  // 上と下の欄に隠れる高さ。欄か canvas の大きさが変わったときだけ測り直す（constructor の ResizeObserver）。
  // 毎フレーム、DOM を書き換えた直後（右下の地図・上の段）に測ると、そのたびにブラウザに配置を計算し直させる。
  private covered: Covered | undefined;
  private readonly focus = new Vector3();
  private continueAt?: { step: Tile; time: number } | undefined;
  private readonly minimap = new Minimap(tile => {
    if (this.me(this.town.serverNow())?.map !== OUTDOOR.id) return false;
    this.walkTo(tile);
    return true;
  });

  constructor(parent: HTMLElement, renderer: WebGLRenderer, town: TownConnection, onFrame: () => void, ground: Groundwork, private readonly loading: Loading) {
    this.builder = ground.builder;
    this.parent = parent;
    this.town = town;
    this.onFrame = onFrame;
    this.renderer = renderer;
    this.renderer.domElement.classList.add("town3d");
    parent.append(this.renderer.domElement);

    this.scene.background = this.sky;
    this.scene.add(this.hemi, this.key);
    this.world = new TownWorld(this.scene, renderer, this.key, ground);
    this.people = new People(parent, this.renderer.domElement, this.scene, town, (eye, at) => this.world.cutFrom(eye, at));
    this.display = new Display3D(parent, this.renderer.domElement, this.scene, this.camera, town, this.people, this.world);
    this.rooms = new Rooms(parent, renderer, this.camera, this.scene, this.people.root);
    this.horizon = new Horizon(this.scene, renderer, this.camera);
    this.eyesSwitch = new EyesSwitch(() => this.switchEyes());
    this.shine();

    // キーとジョイスティックの向きは、画面の上で見た向き。カメラを回した分だけ回して、地図の上の向きにする。
    // 掲示板に寄っている間は歩かない。寄ると「戻る」が出てフォーカスが移るので、そこで押したままのキーと指を離したことになる。
    this.keys = listenForWalk(step => this.push(step), event => this.display.holds(event), () => this.dressing || !!this.top || this.display.reading,
      { on: () => this.eyes.on, spin: by => { this.spin = by; } });
    this.checkLook = listenForLook(renderer.domElement, {
      active: () => !this.dressing && this.eyes.on && !this.top && !this.display.reading,
      sweep: (dx, dy) => { this.yaw += this.eyes.sweep(dx, dy); },
      walks: event => !this.display.holds(event) && !this.display.onFace(event) && this.people.at(event) === null,
      tap: event => this.walkAhead(event),
    });
    // マウスのクリックで、そのマスへ歩く。ほかの人を押したときは歩かない。指では、Phaser の画面と同じくジョイスティックを出す（client/src/stick.ts）ので、ここでは歩かない。
    // 自分の目線では、なぞると見回すので、動かさずに離したときに歩く（上の listenForLook の tap）。
    this.renderer.domElement.addEventListener("pointerdown", event => {
      if (this.top || this.eyes.on || event.pointerType === "touch" || event.button !== 0 || this.display.holds(event) || this.people.at(event) !== null) return;
      const { x, y } = this.onCanvas(event), tile = tileAtScreen(this.camera, x, y, this.relief);
      if (tile !== null) this.walkTo(tile);
    });
    // 「右に回す」は、カメラが自分の右へ回り込む向き。画面の上では、町が時計回りに回る。
    const turn = element("turn", HTMLDivElement);
    turn.hidden = false;
    // 指・ペン・マウスでは、触れた瞬間（pointerdown）に回す。ジョイスティックを倒したまま 2 本目の指で押すと、
    // ブラウザは click を作らない（ジョイスティックが 1 本目の指を捕まえている。client/src/stick.ts）。
    // click で回すのは、キーボード（Enter・Space）で押したとき（detail が 0）だけ。指やマウスのあとに来る click は、
    // pointerdown で回し終えているので捨てる。
    for (const [id, by] of [["turn-left", 1], ["turn-right", -1]] as const) {
      const button = element(id, HTMLButtonElement);
      button.addEventListener("pointerdown", event => { if (event.button === 0) this.turn(by); });
      button.addEventListener("click", event => { if (event.detail === 0) this.turn(by); });
    }

    // 確かめるときに、マスが画面のどこに描かれるか、自分がどのマップのどのマスにいるかを読む。開発中だけ置く。
    if (import.meta.env.DEV) {
      const tileOnScreen = (tile: Tile) => {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const at = feetAt(this.here.id, tile).project(this.camera);
        return { x: rect.left + ((at.x + 1) / 2) * rect.width, y: rect.top + ((1 - at.y) / 2) * rect.height };
      };
      const whereAmI = () => {
        const now = this.town.serverNow();
        const me = this.me(now);
        if (me === undefined) return null;
        const { x, y } = positionAt(me.motion, now);
        const tile = { x: Math.round(x), y: Math.round(y) };
        const region = regionAt(mapOf(this.town.layout, me.map), tile);
        return { map: me.map, tile, area: region.name, bgm: region.bgm };
      };
      const town3d = {
        // 今の町の、自分のいるマップを描き終えて、カメラも止まっているか。扉をくぐった直後の、まだ前のマップを出している 1 コマは false。
        settled: () => {
          const me = this.me(this.town.serverNow());
          return me !== undefined && mapOf(this.town.layout, me.map) === this.here && !this.entering && this.rooms.current && !this.display.moving;
        },
        fov: () => this.camera.fov,
        turns: () => this.turns,
        yaw: () => this.yaw,
        // 自分の目線にしているか、寄った割合、用意を待っているか、見下ろす角度、カメラの場所。
        eyes: () => ({ on: this.eyes.on, share: this.eyes.share, waiting: this.eyes.waiting, pitch: this.eyes.pitch, at: this.camera.position.toArray(), near: this.camera.near }),
        // 動きがあって、多く描いているか。
        busy: () => this.lastFrame < this.busyUntil,
        info: () => this.renderer.info.render,
        // 今かかっている霧（なければ null）と、カメラから注視点（自分の足元の少し上）までの距離。
        fog: () => (this.scene.fog instanceof Fog ? { near: this.scene.fog.near, far: this.scene.fog.far } : null),
        // 塗ってある、空と霧の色。見晴らし台では、空のドームの真ん中と、雲の色も。
        sky: () => ({
          back: this.scene.background instanceof Color ? this.scene.background.getHexString() : null,
          fog: this.scene.fog?.color.getHexString() ?? null,
          ...this.top?.view?.painted(),
        }),
        focusDistance: () => this.camera.position.distanceTo(this.focus),
        people: () => this.people.drawn(),
        // 今出している部屋（屋外と、部屋ができるのを待っている間は null）と、id の部屋に入ったらその場で出せるか。
        room: () => this.rooms.drawn(this.camera.position, this.focus),
        roomExtrasReady: () => this.rooms.extrasReady,
        roomReady: (id: TownMap["id"]) => this.rooms.prepared(id, this.town.workshops),
        // GPU にある形と絵の数。画面にまだ映っていない屋外の物は、初めて映ったときに載る。先に全部を 1 回描いて、数をそろえる。
        memory: () => {
          const culled: Object3D[] = [];
          this.scene.traverse(object => { if (object.frustumCulled) culled.push(object); });
          for (const object of culled) object.frustumCulled = false;
          this.renderer.render(this.scene, this.camera);
          for (const object of culled) object.frustumCulled = true;
          return { ...this.renderer.info.memory };
        },
      };
      Object.assign(window, { tileOnScreen, whereAmI, town3d, lookoutYaw: () => this.top?.direction?.yaw });
    }
    const remeasure = () => { this.covered = undefined; };
    const bars = new ResizeObserver(remeasure);
    for (const id of ["status", "menu-button", "online", "talk"]) bars.observe(element(id, HTMLElement), { box: "border-box" });
    bars.observe(parent, { box: "border-box" });
    // 画面を回したときは、大きさが変わらなくても、切り欠きの分（safe-area）で欄の位置が変わる。
    window.addEventListener("resize", remeasure);
    const pace = new Pace();
    this.renderer.setAnimationLoop(time => { if (!this.dressing && pace.due(time, time < this.busyUntil ? MOVING : STILL)) this.frame(time); });
  }

  // カメラを 45 度の by 回分だけ回す。キーやジョイスティックを押したままなら、押している画面の向きに合わせて歩き直す。
  private turn(by: number): void {
    if (this.top || this.eyes.on) return;
    this.turns += by;
    this.parked = false;
    if (this.held !== undefined) this.walkByKey(turnStep(this.held, this.turns));
  }

  // 自分の目線と、上からの見え方を切り替える。初めて目線にするときだけ、用意ができるのを待つ（Eyes の advance）。
  private switchEyes(): void {
    const { eyes } = this, was = eyes.wanted;
    if (this.top || !this.canSwitch) return;
    eyes.press(this.lastFrame);
    if (!was) {
      this.scenery ??= prepareScenery(this.builder);
      this.world.fillIn(this.here.id === OUTDOOR.id ? { camera: this.camera, feet: this.feet } : undefined);
    } else if (!eyes.wanted) {
      // いちばん近い 45 度の向きにそろえる。
      this.turns = Math.round(this.yaw / TURN);
      if (this.calm.matches) this.yaw = this.turns * TURN;
      this.hideEyesHint?.();
      eyes.on = false;
      // 扉に背を向けて出てきたところなら、向きを変えるまで歩かせない（parked）。
      const { held } = this;
      // 左右の矢印は、回る働きから歩く働きに替わる。歩く向きが替われば、push が歩かせる。
      this.keys.sync();
      if (held !== undefined && held === this.held && !this.parked) this.walkHeld();
    }
  }
  // 船の画面が開いて、船から降りたか。
  private get canSwitch(): boolean { return this.loading.over && !this.display.sailing; }

  // キーかジョイスティックで押す向きが変わった。自分の目線では、続けて曲がる分は、見回した分と合わせて steer が送る。
  private push(step: Tile | undefined): void {
    const turning = this.held !== undefined && step !== undefined;
    this.held = step;
    // 上からの見え方では扉が見えているので、離さなくても、向きを変えれば歩かせる。
    if (step === undefined || !this.eyes.on) this.parked = false;
    if (step !== undefined) this.hideEyesHint?.();
    if (this.parked || (turning && this.eyes.on)) return;
    this.walkHeld();
  }
  // 押している向きを地図の上の向きにして、歩く。離していれば止まる。
  private walkHeld(): void {
    const { held } = this;
    this.sent = held && (this.eyes.on ? headingFrom(angleOf(held) + this.yaw) : turnStep(held, this.turns));
    this.sentAt = performance.now();
    this.walkByKey(this.sent);
  }
  // 自分の目線で歩いている間、毎フレーム呼ぶ。見ている向きに、歩く向きを合わせる。道を送る間隔は、ジョイスティックと同じ。
  private steer(): void {
    const { held, sent } = this;
    if (!this.eyes.on || held === undefined || this.parked || this.entering || performance.now() - this.sentAt < TURN_EVERY_MS) return;
    if (sent === undefined || headingFrom(angleOf(held) + this.yaw, sent) !== sent) this.walkHeld();
  }

  private dressing = false;

  pauseForLook(paused: boolean): void {
    this.dressing = paused;
    if (paused) {
      this.keys.release();
      this.checkLook();
    }
  }

  private frame(time: number): void {
    // 前のフレームからの秒。最初のフレームの時刻は、constructor で読んだ時刻より少し前のことがあるので、0 より小さくしない。
    const seconds = Math.max(0, Math.min(0.1, (time - this.lastFrame) / 1000));
    this.lastFrame = time;
    this.checkLook();
    const now = this.town.serverNow();
    // 町に入る（snapshot が届く）までは、サーバーの時計が分からない。
    if (this.town.you !== null && this.daylight.turn(now)) this.shine();
    if (this.continueAt && now >= this.continueAt.time) this.walkByKey(this.continueAt.step);
    // 大きさは、このフレームで DOM を書き換える前に読む。
    const size = this.fit();

    if (this.drawnLayout !== this.town.layout) {
      this.drawnLayout = this.town.layout;
      this.minimap.workshops(this.town.workshops, this.town.layout);
      const here = this.town.layout.maps.get(this.here.id);
      if (here === undefined) this.enter(mapOf(this.town.layout, OUTDOOR.id));
      else {
        this.here = here;
        if (!this.top) this.drawGround();
      }
    }
    const me = this.me(now);
    if (me !== undefined && me.map !== this.here.id) this.enter(mapOf(this.town.layout, me.map), me);
    if (this.here.id === "belfry" || this.here.id === "belfry-top") this.scenery ??= prepareScenery(this.builder);
    if (this.here.id === "belfry-top") {
      this.overlook(time, seconds, size, now, me);
      this.onFrame();
      return;
    }
    // 部屋を先に組み立てるのは、町を建て終えてから。重ねると、町が出るのが遅れる。
    const roomed = this.rooms.show(this.here, this.world.built ? me?.motion.path.at(-1) : undefined, this.town.workshops, false, this.eyes.on);
    if (this.entering && !this.rooms.waiting) {
      this.entering = false;
      // 船の画面が開く前なら、扉をくぐったのではなく、建物の中から始まった。
      if (this.loading.over) this.display.enter();
    }
    this.minimap.show(this.town.members, this.town.you, now);
    // 船で着く人は、降りるまで船の上に描く。自分が乗っていれば、カメラも船を追う。
    const riders = this.display.sail(me, now, this.loading.over), aboard = this.town.you === null ? null : riders.get(this.town.you);
    const feet = aboard?.feet ?? (me && feetAt(me.map, positionAt(me.motion, this.eyes.on ? eyesTime(this.here, me.motion, now) : now)));
    if (feet !== undefined) this.focus.copy(this.feet.copy(feet)).y += FOCUS_HEIGHT;
    const { eyes } = this, goal = this.turns * TURN;
    eyes.advance(time, seconds, { ready: this.prepareEyes(), open: this.canSwitch, calm: this.calm.matches });
    // 押したままの左右の矢印を、切り替わった見え方の働きにする。
    this.keys.sync();
    this.eyesSwitch.show(eyes.waiting ? "waiting" : eyes.wanted ? "eyes" : "above", this.canSwitch && !this.display.reading);
    if (eyes.on) {
      this.hideEyesHint ??= offerHint("eyes-hint", "左で歩く・右で見回す");
      this.yaw += this.spin * seconds * SPIN_SPEED;
      this.steer();
    } else {
      this.yaw += (goal - this.yaw) * Math.min(1, seconds * TURN_SPEED);
      if (Math.abs(goal - this.yaw) < 1e-3) this.yaw = goal;
    }
    this.display.eyes = eyes.on;
    this.display.eyesShare = eyes.share;
    this.people.within = eyes.inside ? this.feet : undefined;
    this.people.show(this.here, now, riders);
    this.aim(size, seconds);
    this.seeFar(eyes.share > 0);
    this.people.label(this.camera, size);
    this.rooms.look(this.camera.position, this.focus, eyes.inside);
    // 屋外の、今の見え方。建物の中では undefined。
    const view = this.here.id === OUTDOOR.id && feet !== undefined ? { camera: this.camera, feet } : undefined;
    // 町に入る（snapshot が届く）までは、工房と鐘楼の段が分からない。
    if (me !== undefined) {
      this.world.showBelfry(this.town.facility.stage);
      this.world.sync(this.town.layout, this.town.workshops, view);
    }
    // 掲示板に寄っている間と、自分の目線の間は、自分を見せなくてよいので、半透明にした物を元に戻し、丘の穴も閉じる。
    this.world.frame(this.camera, this.display.reading || eyes.share > 0 ? undefined : feet, seconds, eyes.share > 0 ? sharpness(this.camera.fov, size.height) : undefined);
    // 町のボクセルの地面を置き終えるまでは、平らな地面を見せておく。部屋には自分の床があるので隠す。
    if (this.ground !== undefined) this.ground.visible = !roomed && !(this.here.id === OUTDOOR.id && this.world.paved);
    this.display.show(this.here, size, this.covered ?? { top: 0, bottom: 0 }, now);
    // 自分の周りの物を置けた割合。建物の中から始まったときは、部屋が出たら 1。船の画面が開いたあとは数えない。
    const placed = me === undefined || this.loading.over ? undefined : view === undefined ? Number(!this.rooms.waiting) : this.world.placed(view);
    if (placed === 1) this.world.reveal();
    if (!this.rooms.waiting) {
      this.renderer.render(this.scene, this.camera);
      if (import.meta.env.DEV) Object.assign(window, { drawnAt: now });
    }
    // 全部置けて、それを描いたら、船の画面を開ける。
    if (placed === 1) this.loading.end();
    else if (placed !== undefined) this.loading.set(PROGRESS.entered + (1 - PROGRESS.entered) * placed);
    if (this.moving(now, goal)) this.busyUntil = time + SETTLE_MS;
    this.onFrame();
  }

  // 今の光を、シーンの全部に塗る。光が替わったときと、屋外と建物の中を行き来したときに呼ぶ。
  private shine(): void {
    const { daylight: { light }, hemi, key } = this;
    hemi.color.copy(light.skyC);
    hemi.groundColor.copy(light.gnd);
    // 部屋には、屋外の空の光が差さない所が多い。夜も家具と人を見分けられるように、全体の光の強さは昼より下げず、色だけを替える。
    hemi.intensity = this.outdoor ? light.hemi : NOON.hemi;
    key.color.copy(light.keyC);
    key.intensity = light.key;
    this.sky.copy(light.mid);
    this.fog.color.copy(hazeOf(light));
    this.world.shine(light);
    this.rooms.shine(light);
    this.top?.view?.shine(light);
    this.horizon.shine(light);
    this.people.shine(hemi.intensity + key.intensity);
  }

  // 自分の目線の用意を進め、できたら true。選んでいなければ、何もしない。遠景は、待ちきれずに切り替えたあとに届いても足す。
  private prepareEyes(): boolean {
    if (!this.eyes.wanted) return false;
    const far = this.horizon.prepare(this.scenery?.(false), this.daylight.light);
    return far && this.world.filledIn;
  }
  // カメラを置いたあとに呼ぶ。屋根のない闘技場では、空だけを見せる。
  private seeFar(eyes: boolean): void {
    const arena = this.here.id === "arena";
    const fog = this.horizon.show(eyes && (this.here.id === OUTDOOR.id || arena), this.camera.position, arena);
    if (this.outdoor) this.scene.fog = fog ?? this.fog;
    if (eyes) this.camera.layers.enable(EYES_LAYER);
    else this.camera.layers.disable(EYES_LAYER);
  }

  // ほかのマップを描き始める。見晴らし台にいたなら、そこの物を片付ける。me は、そのマップに着いた自分。
  private enter(map: TownMap, me?: Placed): void {
    const previous = this.top, from = this.here.id;
    previous?.ui.dispose();
    previous?.view?.dispose();
    this.top = undefined;
    this.here = map;
    // 見晴らし台は、上からの見え方のカメラのまま開く。降りたら、目線に戻る。
    const open = map.id !== "belfry-top";
    // 見晴らし台にいる間は、用意が終わっても advance を呼ばない。降りるときに調べ、扉を背にした目線で出す。
    if (open) this.eyes.prepare(this.lastFrame, this.prepareEyes());
    this.eyes.jump(open);
    if (this.eyes.on) {
      this.yaw = (me && yawFromDoor(map, from, me.motion.path[0])) ?? this.yaw;
      // 前へ歩いていたなら、扉の先でもそのまま前へ進む。
      this.sent = undefined;
      this.parked = this.held !== undefined && this.held.y >= -Math.abs(this.held.x);
    }
    this.drawGround();
    if (!open) {
      this.camera.near = nearOf(0);
      this.seeFar(false);
    }
    // 塔を隠していた間の影を、次に屋外を描くときに作り直す。
    if (previous?.view) this.world.reveal();
    this.entering = true;
  }

  private overlook(time: number, seconds: number, size: Size, now: number, me: Placed | undefined): void {
    const canvas = this.renderer.domElement;
    if (!this.top) {
      // 見晴らし台は、押したままのキーを聞かない。離しておかないと、降りたあとも歩くか回り続ける。
      this.keys.release();
      this.held = this.continueAt = undefined;
      this.eyesSwitch.show(this.eyes.wanted ? "eyes" : "above", false);
      this.top = {
        since: time,
        ui: controls(canvas, () => this.camera.fov / Math.max(1, canvas.clientHeight), () => this.walkTo({ x: 0, y: 1 }), () => this.top?.view !== undefined),
      };
    }
    const top = this.top;
    this.display.overlook();
    this.minimap.show(this.town.members, this.town.you, now);
    this.display.sail(me, now, this.loading.over);
    if (me) {
      this.world.showBelfry(this.town.facility.stage);
      this.world.sync(this.town.layout, this.town.workshops);
    }
    // 部屋と同じ時間だけ待ち、そのあとは町も遠景も、できた分だけで開く。
    const late = time - top.since >= BUILD_LIMIT, packed = this.scenery?.(late);
    // 一度見えたら、工房や鐘楼の建て替えで再び隠さない。
    if (!top.view && packed && (this.world.built || late)) {
      top.view = lookout(this.scene, this.camera, this.world, packed, this.daylight.light);
      this.world.reveal();
      this.entering = false;
      if (this.loading.over) this.display.enter();
    }
    this.rooms.show(this.here, undefined, this.town.workshops, !top.view);
    if (!top.view) return;
    if (size.width && size.height) this.camera.aspect = size.width / size.height;
    const direction = top.ui.frame(seconds * 1000);
    if (direction !== top.direction) this.busyUntil = time + SETTLE_MS;
    top.direction = direction;
    top.ui.talk(upstairs(this.town, now), this.town, now);
    top.view.frame(direction);
    this.world.frame(this.camera, undefined, seconds);
    this.renderer.render(this.scene, this.camera);
    if (import.meta.env.DEV) Object.assign(window, { drawnAt: now });
    if (!this.loading.over && me) this.loading.end();
  }

  // なめらかに見せたい動きがあるか。
  private moving(now: number, goal: number): boolean {
    if (!this.loading.over || this.eyes.moving || (!this.eyes.on && this.yaw !== goal) || this.display.moving) return true;
    if (this.eyes.on) {
      const { gaze, yaw, eyes: { pitch } } = this, turned = gaze.yaw !== yaw || gaze.pitch !== pitch;
      Object.assign(gaze, { yaw, pitch });
      // 自分は映らないが、歩くと景色が動く。
      const me = this.town.you === null ? undefined : this.town.members.get(this.town.you);
      if (turned || (me !== undefined && now < walkEndsAt(me.motion))) return true;
    }
    // 画面に映っていない人は数えない。町に人がいる間は、ボットがどこかを歩いている。
    for (const { map, motion } of this.town.members.values()) {
      if (map !== this.here.id || now >= walkEndsAt(motion)) continue;
      const at = feetAt(map, positionAt(motion, now)).project(this.camera);
      if (at.z < 1 && Math.abs(at.x) < EDGE && Math.abs(at.y) < EDGE) return true;
    }
    return false;
  }

  // canvas を parent いっぱいにし、中は端末の解像度（掲示板に寄っているときのほかは 2 倍まで）で描く。canvas の CSS の大きさを返す。
  private fit(): Size {
    const canvas = this.renderer.domElement;
    const ratio = this.display.still ? deviceRatio() : Math.min(deviceRatio(), MAX_PIXEL_RATIO);
    const width = this.parent.clientWidth;
    const height = this.parent.clientHeight;
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) this.renderer.setSize(width, height);
    return { width, height };
  }

  // カメラを、自分（注視点）を追う位置に置く。自分は、上と下の欄に隠れない範囲の真ん中に見せる（Phaser の画面の framing と同じ考え）。
  // 自分の目線では、自分の目の高さから見る（client/src/eyes3d/eyes.ts の view）。欄の分のずらしはしない。
  // 掲示板に寄っている間は、自分の代わりに掲示板を見る（client/src/display3d/display.ts の view）。どちらの見え方からも寄る。
  private aim(size: Size, seconds: number): void {
    const { width, height } = size;
    // 親が一時的に 0×0 になったとき（隠したときなど）は、縦横比が NaN になるので、カメラを動かさない。
    if (width === 0 || height === 0) return;
    const covered = (this.covered ??= coveredByBars(this.renderer.domElement.getBoundingClientRect()));
    const usual = cameraDistance(height);
    // 霧は、寄っている間も変えない。掲示板はいつもの注視点より近くなるので、霧はかからない。
    Object.assign(this.fog, fogRange(usual, this.daylight.light));
    const above = { focus: this.focus, yaw: this.yaw, elevation: ELEVATION, distance: usual };
    const { focus, yaw, elevation, distance } = this.display.view(this.eyes.view(above, this.feet), size, covered, seconds);
    // 掲示板は、上からの見え方と同じ画角とずらしで見る（board-pose.ts）。
    const share = this.eyes.share * (1 - this.display.approach);
    this.camera.aspect = width / height;
    this.camera.fov = fovAt(this.camera.aspect, share);
    this.camera.near = nearOf(this.eyes.share);
    this.camera.position.copy(focus).add(cameraOffset(yaw, distance, elevation));
    this.camera.lookAt(focus);
    // 注視点は、絵の真ん中に写る。絵を (上 - 下) / 2 だけ上にずらして切り出すと、注視点が隠れない範囲の真ん中に来る。
    this.camera.setViewOffset(width, height, 0, (-(covered.top - covered.bottom) / 2) * (1 - share), width, height);
    this.camera.updateMatrixWorld();
  }

  // 屋外の町を見せているか。見晴らし台からも見える。
  private get outdoor(): boolean { return this.here.id === OUTDOOR.id || this.here.id === "belfry-top"; }

  // 自分のいるマップの地面を描き直す。1 マスを 1 画素にした絵を、マップの大きさの面に貼る。
  private drawGround(): void {
    if (this.ground !== undefined) {
      this.scene.remove(this.ground);
      this.ground.geometry.dispose();
      this.ground.material.map?.dispose();
      this.ground.material.dispose();
    }
    const { outdoor } = this;
    this.world.show(outdoor);
    this.scene.fog = outdoor ? this.fog : null;
    this.scene.background = outdoor ? this.sky : this.well;
    this.shine();
    if (this.here.id === "belfry-top") {
      this.ground = undefined;
      return;
    }
    const { width, height } = this.here;
    const texture = new DataTexture(groundPixels(groundColors(this.here), width, height), width, height);
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = NearestFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    this.ground = new Mesh(new PlaneGeometry(width * VOXELS, height * VOXELS).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: texture }));
    this.ground.position.set((width * VOXELS) / 2, 0, (height * VOXELS) / 2);
    this.scene.add(this.ground);
  }

  // 自分の、今いるマップと motion。扉まで歩き終えていれば、扉の向こう。いた建物がなくなって、外に出た知らせを待つ間は undefined。
  private me(now: number): Placed | undefined {
    const you = this.town.you === null ? undefined : this.town.members.get(this.town.you);
    const me = you && settle(this.town.layout, you, now);
    return me && this.town.layout.maps.has(me.map) ? me : undefined;
  }

  // ここから下の 2 つは、Phaser の画面（client/src/town-scene.ts）の walkByKey・walkTo と同じ。step は地図の上の向き。
  // 最後に押した向き（離したら undefined）。断られた道は、送ったときではなく、いま押している向きでやり直す。
  private pressing: Tile | undefined;
  private walkByKey(step?: Tile): void {
    this.continueAt = undefined;
    this.pressing = step;
    const now = this.town.serverNow();
    const me = this.me(now);
    if (!me || me.map === "belfry-top" || this.display.sailing) return;
    const map = mapOf(this.town.layout, me.map), start = routePoint(map, me.motion, now, step ? "nearest" : "ahead");
    const { path, more } = step ? keyPath(map, start, step) : { path: [start] as const, more: false };
    if (path.length === 1 && now >= walkEndsAt(me.motion)) return;
    const result = walk(this.town.layout, me, me.map, path, now);
    if (!result.ok) return;
    if (step && more) this.continueAt = { step, time: walkEndsAt(result.placed.motion) - 150 };
    this.town.move(result.placed, path, now, () => this.walkByKey(this.pressing));
  }

  // マウスの場所。町の canvas の真ん中が 0 で、端が -1 と 1（y は上が正）。
  private onCanvas({ clientX, clientY }: MouseEvent): Vector2 {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    return new Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2);
  }
  // 今いるマップの、地面の高低。
  private get relief() { return this.here.id === OUTDOOR.id ? this.world.reliefFrom(this.camera.position) : roomRelief(this.here.id); }

  // 自分の目線で、押したところへ歩く。手前に壁や物があれば、そこが扉か、扉のある建物のときだけ、扉へ歩く。
  private walkAhead(event: PointerEvent): void {
    const { camera, caster, relief } = this, at = this.onCanvas(event), ground = groundAtScreen(camera, at.x, at.y, relief);
    const solid: Object3D[] = [];
    this.scene.traverseVisible(part => {
      if (part instanceof Mesh && !(part instanceof InstancedMesh || part instanceof BatchedMesh) && !(part.material as Material).transparent) solid.push(part);
    });
    caster.setFromCamera(at, camera);
    // 自分の目線だけで描く面も、手前の壁に数える。
    caster.layers.mask = camera.layers.mask;
    caster.far = ground?.distanceTo(camera.position) ?? camera.far;
    const wall = caster.intersectObjects(solid, false).find(({ point }) => point.y > (relief?.at(point.x, point.z) ?? 0) + ABOVE_GROUND)?.point;
    if (wall === undefined) {
      if (ground !== null) this.walkTo(tileAtWorld(ground.x, ground.z));
      return;
    }
    const { direction } = caster.ray, map = this.here;
    for (const deep of [0, DOOR_DEPTH, -DOOR_DEPTH]) {
      const tile = tapTarget(map, tileAtWorld(wall.x + direction.x * deep, wall.z + direction.z * deep), this.town.layout);
      if (map.doors.some(door => door.tile.x === tile.x && door.tile.y === tile.y)) return this.walkTo(tile);
    }
    // 扉でなければ、低い物は、その下のマスを押したと見る。家具の前の面がマスの境にあるので、少し奥のマスを見る。
    const under = tileAtWorld(wall.x + direction.x / 2, wall.z + direction.z / 2);
    if (map.walkable(under) && wall.y < (relief?.at(wall.x, wall.z) ?? 0) + SEAT) return this.walkTo(under);
  }

  private walkTo(tapped: Tile): void {
    const now = this.town.serverNow();
    const me = this.me(now);
    if (me === undefined || me.map !== this.here.id || this.display.sailing) return;
    const map = mapOf(this.town.layout, me.map);
    // 壁の上や、行けないマスをタップしたときは、歩かない。
    const path = tapPath(map, routePoint(map, me.motion, now), tapTarget(map, tapped, this.town.layout));
    if (path === null) return;
    const result = walk(this.town.layout, me, me.map, path, now);
    if (!result.ok) return;
    this.continueAt = undefined;
    this.town.move(result.placed, path, now, () => this.walkTo(tapped));
  }
}
