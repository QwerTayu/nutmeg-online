import {
  DAYLIGHT,
  type MemberId,
  OUTDOOR,
  type Placed,
  type Presence,
  type Tile,
  type Town,
  type TownMap,
  WORLD_SCALE,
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
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  Fog,
  HemisphereLight,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NearestFilter,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { TownConnection } from "./connection";
import { element } from "./element";
import { type Covered, type Size, coveredByBars } from "./framing";
import { groundColors, groundPixels } from "./ground3d";
import { keyPath, listenForWalk, tapPath } from "./keys";
import { tapTarget } from "./maps";
import { Minimap } from "./minimap-view";
import { avatarHue } from "./online";
import { Rooms } from "./rooms3d/room";
import { deviceRatio } from "./scale";
import { FOCUS_HEIGHT, FOV, TURN, VOXELS, cameraDistance, cameraOffset, fogRange, tileAtScreen, turnStep, worldOf } from "./view3d";
import "./town3d.css";

// 町を three.js の 3D で描く画面（段階 24 の 1 つ目の PR の土台）。URL に ?town3d=1 を付けたときだけ、Phaser の町の画面の代わりに使う（client/src/main.ts）。
// 描くのは、マップの地面（マスごとの色の平らな面）と、人の仮の印（色の付いた円柱）だけ。ボクセルの住人・建物は、あとの PR で入れる。
// 歩けるマス・道の探し方・サーバーとの同期・扉の出入りは、Phaser の画面（client/src/town-scene.ts）と同じ関数を使う。

// 空と光は、昼の光（docs/design/tokens.json の daylight.day。見本と同じ値）。
const DAY = DAYLIGHT.day;
// 3D の canvas の細かさの上限（端末の px と CSS px の比）。見本と同じく 2 倍までにして、描く手間を抑える。
const MAX_PIXEL_RATIO = 2;
// 回すボタンを押してから、新しい向きに着くまでの速さ（1 秒あたり、残りの角度の何倍を詰めるか）。
const TURN_SPEED = 8;
// 人の仮の印の太さ（マス）。体の四角（半幅 0.3 マス）より少しだけ太くする。
const MARKER_RADIUS = 0.35;

type Marker = { readonly body: Mesh<CylinderGeometry, MeshLambertMaterial> };

// 3D の町を描く renderer。WebGL2 を作れない端末（GPU を使わない設定のブラウザ、古い端末）では null。
// 描けるかは、町につなぐ前に、これを呼んで確かめる（client/src/main.ts）。
export function makeRenderer(): WebGLRenderer | null {
  try {
    return new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
}

export class Town3D {
  private readonly parent: HTMLElement;
  private readonly town: TownConnection;
  private readonly onFrame: () => void;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 4, 9000);
  private readonly sea: Mesh<PlaneGeometry, MeshBasicMaterial>;
  // 屋外の霧。建物の中では外す（drawGround）。始まりと終わりは、カメラの距離に合わせる（aim）。
  private readonly fog = new Fog(new Color(DAY.low).lerp(new Color(DAY.mid), 0.45), DAY.near, DAY.far);
  private ground: Mesh<PlaneGeometry, MeshBasicMaterial> | undefined;
  private readonly markerShape = new CylinderGeometry(
    MARKER_RADIUS * VOXELS, MARKER_RADIUS * VOXELS, WORLD_SCALE.personTiles * VOXELS, 20,
  ).translate(0, (WORLD_SCALE.personTiles * VOXELS) / 2, 0);
  private readonly ring = new Mesh(
    new RingGeometry(0.44 * VOXELS, 0.56 * VOXELS, 32).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: roleHex("nameplate-text") }),
  );
  private readonly markers = new Map<MemberId, Marker>();
  // 建物の中（案内所・工房・酒場）の床・壁・家具。
  private readonly rooms = new Rooms(this.scene);
  // 自分がいるマップと、地面を描いたときの町（工房が建つと、町の地図が替わる）。
  private here: TownMap = OUTDOOR;
  private drawnLayout: Town | undefined;
  // 回すボタンで決めた向き（45 度の何回分か）と、今見せている向き（ラジアン。決めた向きへ少しずつ近づける）。
  private turns = 0;
  private yaw = 0;
  // キーかジョイスティックで押している向き（画面の上で見た向き）。押していなければ undefined。回したら、地図の上の向きを引き直す。
  private held: Tile | undefined;
  private lastFrame = performance.now();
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

  constructor(parent: HTMLElement, renderer: WebGLRenderer, town: TownConnection, onFrame: () => void) {
    this.parent = parent;
    this.town = town;
    this.onFrame = onFrame;
    this.renderer = renderer;
    this.renderer.domElement.classList.add("town3d");
    parent.append(this.renderer.domElement);

    this.scene.background = new Color(DAY.mid);
    const hemi = new HemisphereLight(DAY.skyC, DAY.gnd, DAY.hemi);
    const key = new DirectionalLight(DAY.keyC, DAY.key);
    key.position.set(...DAY.sun);
    this.scene.add(hemi, key);
    // 屋外の町のまわりは海にする。地面より少し下に置き、地面の縁と重ならないようにする。
    this.sea = new Mesh(new PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: DAY.sea[0] }));
    this.sea.position.set((OUTDOOR.width * VOXELS) / 2, -1, (OUTDOOR.height * VOXELS) / 2);
    this.ring.position.y = 0.5;
    this.scene.add(this.sea, this.ring);

    // キーとジョイスティックの向きは、画面の上で見た向き。カメラを回した分だけ回して、地図の上の向きにする。
    listenForWalk(step => {
      this.held = step;
      this.walkByKey(step && turnStep(step, this.turns));
    }, () => false);
    // マウスのクリックで、そのマスへ歩く。指では、Phaser の画面と同じくジョイスティックを出す（client/src/stick.ts）ので、ここでは歩かない。
    this.renderer.domElement.addEventListener("pointerdown", event => {
      if (event.pointerType === "touch" || event.button !== 0) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const tile = tileAtScreen(
        this.camera,
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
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
        const at = worldOf(tile).project(this.camera);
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
        turns: () => this.turns,
        yaw: () => this.yaw,
        info: () => this.renderer.info.render,
        // 今かかっている霧（なければ null）と、カメラから注視点（自分の足元の少し上）までの距離。
        fog: () => (this.scene.fog instanceof Fog ? { near: this.scene.fog.near, far: this.scene.fog.far } : null),
        focusDistance: () => this.camera.position.distanceTo(this.focus),
        // 今出している部屋（屋外では null）と、GPU に載せている形と絵の数。
        room: () => this.rooms.drawn(this.camera.position, this.focus),
        memory: () => this.renderer.info.memory,
      };
      Object.assign(window, { tileOnScreen, whereAmI, town3d });
    }
    const remeasure = () => { this.covered = undefined; };
    const bars = new ResizeObserver(remeasure);
    for (const id of ["status", "menu-button", "online", "talk"]) bars.observe(element(id, HTMLElement), { box: "border-box" });
    bars.observe(parent, { box: "border-box" });
    // 画面を回したときは、大きさが変わらなくても、切り欠きの分（safe-area）で欄の位置が変わる。
    window.addEventListener("resize", remeasure);
    this.renderer.setAnimationLoop(time => this.frame(time));
  }

  // カメラを 45 度の by 回分だけ回す。キーやジョイスティックを押したままなら、押している画面の向きに合わせて歩き直す。
  private turn(by: number): void {
    this.turns += by;
    if (this.held !== undefined) this.walkByKey(turnStep(this.held, this.turns));
  }

  private frame(time: number): void {
    // 前のフレームからの秒。最初のフレームの時刻は、constructor で読んだ時刻より少し前のことがあるので、0 より小さくしない。
    const seconds = Math.max(0, Math.min(0.1, (time - this.lastFrame) / 1000));
    this.lastFrame = time;
    const now = this.town.serverNow();
    if (this.continueAt && now >= this.continueAt.time) this.walkByKey(this.continueAt.step);
    // 大きさは、このフレームで DOM を書き換える前に読む。
    const size = this.fit();

    if (this.drawnLayout !== this.town.layout) {
      this.drawnLayout = this.town.layout;
      this.minimap.workshops(this.town.workshops, this.town.layout);
      this.here = this.town.layout.maps.get(this.here.id) ?? OUTDOOR;
      this.drawGround();
    }
    const me = this.me(now);
    if (me !== undefined && me.map !== this.here.id) {
      this.here = mapOf(this.town.layout, me.map);
      this.drawGround();
    }
    this.minimap.show(this.town.members, this.town.you, now);
    this.placeMarkers(now);
    if (me !== undefined) this.focus.copy(worldOf(positionAt(me.motion, now), FOCUS_HEIGHT));

    const goal = this.turns * TURN;
    this.yaw += (goal - this.yaw) * Math.min(1, seconds * TURN_SPEED);
    if (Math.abs(goal - this.yaw) < 1e-3) this.yaw = goal;
    this.aim(size);
    this.rooms.look(this.camera.position, this.focus);
    this.renderer.render(this.scene, this.camera);
    if (import.meta.env.DEV) Object.assign(window, { drawnAt: now });
    this.onFrame();
  }

  // canvas を parent いっぱいにし、中は端末の解像度（2 倍まで）で描く。canvas の CSS の大きさを返す。
  private fit(): Size {
    const canvas = this.renderer.domElement;
    const ratio = Math.min(deviceRatio(), MAX_PIXEL_RATIO);
    const width = this.parent.clientWidth;
    const height = this.parent.clientHeight;
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    if (canvas.clientWidth !== width || canvas.clientHeight !== height) this.renderer.setSize(width, height);
    return { width, height };
  }

  // カメラを、自分（注視点）を追う位置に置く。自分は、上と下の欄に隠れない範囲の真ん中に見せる（Phaser の画面の framing と同じ考え）。
  private aim({ width, height }: Size): void {
    // 親が一時的に 0×0 になったとき（隠したときなど）は、縦横比が NaN になるので、カメラを動かさない。
    if (width === 0 || height === 0) return;
    const covered = (this.covered ??= coveredByBars(this.renderer.domElement.getBoundingClientRect()));
    const distance = cameraDistance(height);
    Object.assign(this.fog, fogRange(distance, DAY));
    this.camera.aspect = width / height;
    this.camera.position.copy(this.focus).add(cameraOffset(this.yaw, distance));
    this.camera.lookAt(this.focus);
    // 注視点は、絵の真ん中に写る。絵を (上 - 下) / 2 だけ上にずらして切り出すと、注視点が隠れない範囲の真ん中に来る。
    this.camera.setViewOffset(width, height, 0, -(covered.top - covered.bottom) / 2, width, height);
    this.camera.updateMatrixWorld();
  }

  // 自分のいるマップの地面を描き直す。1 マスを 1 画素にした絵を、マップの大きさの面に貼る。
  private drawGround(): void {
    if (this.ground !== undefined) {
      this.scene.remove(this.ground);
      this.ground.geometry.dispose();
      this.ground.material.map?.dispose();
      this.ground.material.dispose();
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
    // 建物の中は、屋外の海と空の色の霧を外し、暗い背景にする。
    const outdoor = this.here.id === OUTDOOR.id;
    this.sea.visible = outdoor;
    this.scene.fog = outdoor ? this.fog : null;
    (this.scene.background as Color).set(outdoor ? DAY.mid : roleHex("surface-well"));
    // 部屋には自分の床があるので、マスの色の平らな面は隠す。
    this.ground.visible = !this.rooms.show(this.here, this.town.workshops);
  }

  // 人の仮の印を、今いるマスに置く。自分と違うマップにいる人（建物の中と外）は描かない。町を出た人の印は消す。
  private placeMarkers(now: number): void {
    for (const [memberId, marker] of this.markers) {
      if (this.town.members.has(memberId)) continue;
      this.scene.remove(marker.body);
      marker.body.material.dispose();
      this.markers.delete(memberId);
    }
    this.ring.visible = false;
    for (const presence of this.town.members.values()) {
      const marker = this.markers.get(presence.memberId) ?? this.addMarker(presence);
      const placed = settle(this.town.layout, presence, now);
      marker.body.visible = placed.map === this.here.id;
      if (!marker.body.visible) continue;
      const at = worldOf(positionAt(placed.motion, now));
      marker.body.position.set(at.x, 0, at.z);
      if (presence.memberId === this.town.you) {
        this.ring.position.set(at.x, 0.5, at.z);
        this.ring.visible = true;
      }
    }
  }

  private addMarker(presence: Presence): Marker {
    // 上の段の町にいる人の一覧（client/src/online-bar.ts）の点と、同じ色にする。
    const color = new Color().setHSL(avatarHue(presence.memberId) / 360, 0.65, 0.6, SRGBColorSpace);
    const body = new Mesh(this.markerShape, new MeshLambertMaterial({ color }));
    this.scene.add(body);
    const marker = { body };
    this.markers.set(presence.memberId, marker);
    return marker;
  }

  // 自分の、今いるマップと motion。扉まで歩き終えていれば、扉の向こう。
  private me(now: number): Placed | undefined {
    const you = this.town.you === null ? undefined : this.town.members.get(this.town.you);
    return you && settle(this.town.layout, you, now);
  }

  // ここから下の 2 つは、Phaser の画面（client/src/town-scene.ts）の walkByKey・walkTo と同じ。step は地図の上の向き。
  private walkByKey(step?: Tile): void {
    this.continueAt = undefined;
    const now = this.town.serverNow();
    const me = this.me(now);
    if (!me) return;
    const start = routePoint(me.motion, now, step ? "nearest" : "ahead");
    const { path, more } = step ? keyPath(mapOf(this.town.layout, me.map), start, step) : { path: [start] as const, more: false };
    if (path.length === 1 && now >= walkEndsAt(me.motion)) return;
    const result = walk(this.town.layout, me, me.map, path, now);
    if (!result.ok) return;
    if (step && more) this.continueAt = { step, time: walkEndsAt(result.placed.motion) - 150 };
    this.town.move(result.placed, path, now);
  }

  private walkTo(tapped: Tile): void {
    const now = this.town.serverNow();
    const me = this.me(now);
    if (me === undefined) return;
    const map = mapOf(this.town.layout, me.map);
    // 壁の上や、行けないマスをタップしたときは、歩かない。
    const path = tapPath(map, routePoint(me.motion, now), tapTarget(map, tapped));
    if (path === null) return;
    const result = walk(this.town.layout, me, me.map, path, now);
    if (!result.ok) return;
    this.continueAt = undefined;
    this.town.move(result.placed, path, now);
  }
}
