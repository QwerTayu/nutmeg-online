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
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { TownConnection } from "./connection";
import { Daylight, NOON, askedTime, hazeOf } from "./daylight";
import { element } from "./element";
import { Display3D } from "./display3d/display";
import { type Covered, type Size, coveredByBars } from "./framing";
import { groundColors, groundPixels } from "./ground3d";
import { keyPath, listenForWalk, tapPath } from "./keys";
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
import { type Groundwork, TownWorld } from "./town3d-world/world";
import { ELEVATION, FOCUS_HEIGHT, FOV, TURN, VOXELS, cameraDistance, cameraOffset, fogRange, tileAtScreen, turnStep } from "./view3d";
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
    this.shine();

    // キーとジョイスティックの向きは、画面の上で見た向き。カメラを回した分だけ回して、地図の上の向きにする。
    // 掲示板に寄っている間は歩かない。寄ると「戻る」が出てフォーカスが移るので、そこで押したままのキーと指を離したことになる。
    listenForWalk(step => {
      this.held = step;
      this.walkByKey(step && turnStep(step, this.turns));
    }, event => this.display.holds(event), () => !!this.top || this.display.reading);
    // マウスのクリックで、そのマスへ歩く。ほかの人を押したときは歩かない。指では、Phaser の画面と同じくジョイスティックを出す（client/src/stick.ts）ので、ここでは歩かない。
    this.renderer.domElement.addEventListener("pointerdown", event => {
      if (this.top || event.pointerType === "touch" || event.button !== 0 || this.display.holds(event) || this.people.at(event) !== null) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const tile = tileAtScreen(
        this.camera,
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
        this.here.id === OUTDOOR.id ? this.world.reliefFrom(this.camera.position) : roomRelief(this.here.id),
      );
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
    this.renderer.setAnimationLoop(time => { if (pace.due(time, time < this.busyUntil ? MOVING : STILL)) this.frame(time); });
  }

  // カメラを 45 度の by 回分だけ回す。キーやジョイスティックを押したままなら、押している画面の向きに合わせて歩き直す。
  private turn(by: number): void {
    if (this.top) return;
    this.turns += by;
    if (this.held !== undefined) this.walkByKey(turnStep(this.held, this.turns));
  }

  private frame(time: number): void {
    // 前のフレームからの秒。最初のフレームの時刻は、constructor で読んだ時刻より少し前のことがあるので、0 より小さくしない。
    const seconds = Math.max(0, Math.min(0.1, (time - this.lastFrame) / 1000));
    this.lastFrame = time;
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
    if (me !== undefined && me.map !== this.here.id) this.enter(mapOf(this.town.layout, me.map));
    if (this.here.id === "belfry" || this.here.id === "belfry-top") this.scenery ??= prepareScenery(this.builder);
    if (this.here.id === "belfry-top") {
      this.overlook(time, seconds, size, now, me);
      this.onFrame();
      return;
    }
    // 部屋を先に組み立てるのは、町を建て終えてから。重ねると、町が出るのが遅れる。
    const roomed = this.rooms.show(this.here, this.world.built ? me?.motion.path.at(-1) : undefined, this.town.workshops);
    if (this.entering && !this.rooms.waiting) {
      this.entering = false;
      // 船の画面が開く前なら、扉をくぐったのではなく、建物の中から始まった。
      if (this.loading.over) this.display.enter();
    }
    this.minimap.show(this.town.members, this.town.you, now);
    // 船で着く人は、降りるまで船の上に描く。自分が乗っていれば、カメラも船を追う。
    const riders = this.display.sail(me, now, this.loading.over), aboard = this.town.you === null ? null : riders.get(this.town.you);
    this.people.show(this.here, now, riders);
    const feet = aboard?.feet ?? (me && feetAt(me.map, positionAt(me.motion, now)));
    if (feet !== undefined) this.focus.copy(feet).y += FOCUS_HEIGHT;

    const goal = this.turns * TURN;
    this.yaw += (goal - this.yaw) * Math.min(1, seconds * TURN_SPEED);
    if (Math.abs(goal - this.yaw) < 1e-3) this.yaw = goal;
    this.aim(size, seconds);
    this.people.label(this.camera, size);
    this.rooms.look(this.camera.position, this.focus);
    // 屋外の、今の見え方。建物の中では undefined。
    const view = this.here.id === OUTDOOR.id && feet !== undefined ? { camera: this.camera, feet } : undefined;
    // 町に入る（snapshot が届く）までは、工房と鐘楼の段が分からない。
    if (me !== undefined) {
      this.world.showBelfry(this.town.facility.stage);
      this.world.sync(this.town.layout, this.town.workshops, view);
    }
    // 掲示板に寄っている間は、自分を見せなくてよいので、半透明にした物を元に戻す。
    this.world.frame(this.camera, this.display.reading ? undefined : feet, seconds);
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
    this.people.shine(hemi.intensity + key.intensity);
  }

  // ほかのマップを描き始める。見晴らし台にいたなら、そこの物を片付ける。
  private enter(map: TownMap): void {
    const previous = this.top;
    previous?.ui.dispose();
    previous?.view?.dispose();
    this.top = undefined;
    this.here = map;
    this.drawGround();
    // 塔を隠していた間の影を、次に屋外を描くときに作り直す。
    if (previous?.view) this.world.reveal();
    this.entering = true;
  }

  private overlook(time: number, seconds: number, size: Size, now: number, me: Placed | undefined): void {
    const canvas = this.renderer.domElement;
    if (!this.top) {
      this.held = this.continueAt = undefined;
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
    if (!this.loading.over || this.yaw !== goal || this.display.moving) return true;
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
  // 掲示板に寄っている間は、自分の代わりに掲示板を見る（client/src/display3d/display.ts の view）。
  private aim(size: Size, seconds: number): void {
    const { width, height } = size;
    // 親が一時的に 0×0 になったとき（隠したときなど）は、縦横比が NaN になるので、カメラを動かさない。
    if (width === 0 || height === 0) return;
    const covered = (this.covered ??= coveredByBars(this.renderer.domElement.getBoundingClientRect()));
    const usual = cameraDistance(height);
    // 霧は、寄っている間も変えない。掲示板はいつもの注視点より近くなるので、霧はかからない。
    Object.assign(this.fog, fogRange(usual, this.daylight.light));
    const { focus, yaw, elevation, distance } = this.display.view({ focus: this.focus, yaw: this.yaw, elevation: ELEVATION, distance: usual }, size, covered, seconds);
    this.camera.aspect = width / height;
    this.camera.position.copy(focus).add(cameraOffset(yaw, distance, elevation));
    this.camera.lookAt(focus);
    // 注視点は、絵の真ん中に写る。絵を (上 - 下) / 2 だけ上にずらして切り出すと、注視点が隠れない範囲の真ん中に来る。
    this.camera.setViewOffset(width, height, 0, -(covered.top - covered.bottom) / 2, width, height);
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
  private walkByKey(step?: Tile): void {
    this.continueAt = undefined;
    const now = this.town.serverNow();
    const me = this.me(now);
    if (!me || me.map === "belfry-top" || this.display.sailing) return;
    const map = mapOf(this.town.layout, me.map), start = routePoint(map, me.motion, now, step ? "nearest" : "ahead");
    const { path, more } = step ? keyPath(map, start, step) : { path: [start] as const, more: false };
    if (path.length === 1 && now >= walkEndsAt(me.motion)) return;
    const result = walk(this.town.layout, me, me.map, path, now);
    if (!result.ok) return;
    if (step && more) this.continueAt = { step, time: walkEndsAt(result.placed.motion) - 150 };
    this.town.move(result.placed, path, now);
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
    this.town.move(result.placed, path, now);
  }
}
