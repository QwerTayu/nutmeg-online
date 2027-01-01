import type { TownScreen } from "../town-screen";
import { OUTDOOR, type Lot, type Point, type Town, type Workshop, isWestWorkshop, mapOf } from "@nutmeg/shared";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DirectionalLight,
  FrontSide,
  Frustum,
  Group,
  InstancedMesh,
  LinearMipmapLinearFilter,
  type Material,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  NearestFilter,
  RepeatWrapping,
  type Object3D,
  type PerspectiveCamera,
  SRGBColorSpace,
  type Scene,
  Vector3,
  type WebGLRenderer,
} from "three";
import { type Light, NOON } from "../daylight";
import { type Relief, VOXELS, worldOf } from "../view3d";
import { type Placement, type VoxelMaterials, color, createMaterials, lamps } from "../voxel/grid";
import { NEWS_GLOW } from "../voxel/news";
import { siteBoardAt } from "./buildings";
import { type Builder, makeBuilder } from "./builder";
import { caravel } from "./harbor";
import { dropLabel, siteLabel, workshopLabel } from "./labels";
import { Cutaway } from "./cutaway";
import { lamplight } from "./lamplight";
import { type Strip, TURF, cellar, strips } from "./land";
import { HIDDEN, type Spot, type View, rankFrom, small } from "./order";
import { BERTH, BOARD, BOATS, BUILDINGS, BUNTING, BUNTINGS, GULLS, HOUSES, TREES, SMOKE, TOWER, centerOf, plotOf, scattered } from "./places";
import { SIZE, TILES, floorAt } from "./relief";
import { CASTER_LAYER, Scatter, boundsOf, eyesOnly } from "./scatter";
import { type Sea, sea } from "./sea";
import { type PackedShape, blockedAt, packShape, unpackShape } from "./shape";
import type { Recipe } from "./shapes";
import { Veil, type Veiled, faintOf, fader } from "./veil";

// 屋外の町の、地面・海・建物・小物・光。client/src/town3d.ts が 1 つ作り、町が変わったら sync、毎フレーム frame を呼ぶ。
// 形は Worker が作り（builder.ts）、できた順に置く。何がどこにあるかは places.ts、形の作り方は shapes.ts。
//
// 重さを抑えるための決まり:
// - 斜め上から見えない面は作らない（shape.ts）。自分の目線に切り替えたら、その分だけをあとから足し、自分の目線の間だけ描く（fillIn）。
//  画面に映らない物は描かない（建物は three.js、たくさん置く物は scatter.ts）。
// - 影は、町全体を 1 枚の絵にして、町が変わったときと、太陽が動いたとき（日の出と日の入りのころの、数十秒に 1 回）だけ描き直す。毎フレームは描かない。動く物（住人・鴎）の影は出ない。

// 影の絵の細かさ（px）。町の全体が入るので、1 px がおよそ 0.8 ボクセルになる。
const SHADOW_PX = 2048;
// 影の絵に入れる高さ。いちばん高い港の案内所の旗まで。
const TALLEST = 180;
// 影の絵を写すところの、町の真ん中からの遠さ。
const SUN_FAR = 1600;
const CENTER = new Vector3(SIZE / 2, 0, SIZE / 2);
// 船体の底の高さ。海の面より 9 ボクセル下。
const KEEL = -18;
// 船を泊める場所の、船が入る箱。
const AT_BERTH: readonly Spot[] = [{ x: BERTH[0], z: BERTH[1], width: 80, depth: 180, height: 170 }];
// 船の甲板の上の面。船体の底から測る（harbor.ts の caravel）。
const DECK = 20;

// 自分で光る材質の名前ごとの、時刻の光での明るさ。札（sign）と掲示板（news）は、夜に裏からでも字が読める明るさまで光らせる。
const SIGN_GLOW = 0.35;
const GLOW: Readonly<Record<string, (light: Light) => number>> = {
  pane: ({ pane }) => pane,
  sign: ({ lamp }) => lamp * SIGN_GLOW,
  news: ({ lamp }) => Math.max(NEWS_GLOW, lamp * SIGN_GLOW),
};

// 1 つだけ置いた物。
type Standing = { readonly group: Group; readonly veiled: Veiled };
// 建物の区画に、今あるもの（作っている途中なら standing は前のもの）。
type Sign = ReturnType<typeof workshopLabel | typeof siteLabel> | undefined;
type Slot = {
  shape: string;
  label: string;
  // 今の label の文字を作る。
  write: () => Sign;
  // 形を頼んだ回数と、standing を頼んだのが何回目か。違えば、新しい形を作っている途中。
  asked: number;
  stood: number;
  standing?: Standing;
  sign?: Sign;
};
// まだ Worker に頼んでいない形。spots は、置く場所。
type Ask = { readonly spots: readonly Spot[]; readonly start: () => void };

// 町に入る前に頼んでおける形。地面と海岸線は、どこから始まっても要り、町が育っても変わらない。
export type Groundwork = ReturnType<typeof groundwork>;
export function groundwork() {
  const builder = makeBuilder(), carpet = builder("carpet"), shoreline = builder("shoreline");
  // できなかったときは、町に入ってから TownWorld が知らせて頼み直す。それまでは、黙っておく。
  for (const job of [carpet, shoreline]) job.catch(() => {});
  return { builder, carpet, shoreline };
}

export class TownWorld {
  // 港の船。町に 1 隻だけあり、ふだんは船の泊まるところにいる。初めて来た人を迎えに出るときは、sail で動かす。
  // 舳先はいつも北（海から入ってきた向き）。沖へは、向きを変えずに後ろへ下がって出る（2D の町の船と同じ）。
  private readonly ship = new Group();
  // 船のうち、波に揺れるところ。船の形は、この中に置く。
  private readonly hull = new Group();
  private moored = true;
  // 掲示板。文字の面は、町の表示物（client/src/display3d/）が付ける。
  readonly board = new Group();
  private boardVeiled: Veiled | undefined;
  // 見晴らし台では煙突の煙を隠す。
  readonly smokeCloud = new Group();
  // 鐘楼。中の形は showBelfry で替える。
  readonly tower = new Group();
  private readonly root = new Group();
  private readonly materials: VoxelMaterials = createMaterials();
  // 丘のうち、自分を隠したら穴を開けるところ。
  private readonly cutaway = new Cutaway();
  private readonly cutMaterials: VoxelMaterials = createMaterials();
  private readonly builder: Builder;
  private readonly veil = new Veil();
  private readonly scatters: Scatter[] = [];
  private readonly slots = new Map<string, Slot>();
  private readonly water: Sea = sea();
  private readonly rim = new DirectionalLight();
  private light = NOON;
  private readonly lamplight = lamplight();
  private readonly movers: ((t: number) => void)[] = [];
  private readonly view = new Matrix4();
  // 前のフレームの view。同じなら、画面に映る物も同じ。
  private readonly seen = new Matrix4();
  private readonly frustum = new Frustum();
  private layout: Town | undefined;
  private furnished = false;
  // できなかった、町に 1 つだけの物の頼み直し。
  private readonly missing: (() => void)[] = [];
  private belfryStage: number | undefined;
  private belfry: Standing | undefined;
  private belfryFailed = false;
  // 波・鴎・煙の時刻（秒）。端末が動きを減らす設定なら、止めたままにする。
  private time = 0;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  // 頼んだ形のうち、まだ届いていない数。0 になったら、影の絵を描き直す。
  private pending = 0;
  // sync の間だけ、頼む形をためておく。順番を決めてから、Worker に頼む。
  private asks: Ask[] | undefined;
  // 頼んだ形のうち、まだ届いていないものの置く場所。
  private readonly coming = new Set<readonly Spot[]>();
  // そのうち、画面に映る物がいちばん多かったときの数（placed）。
  private most = 0;
  // 自分の目線に切り替えたことがあるか。あれば、これから置く物の省いた面も、置いたときに頼む。
  private whole = false;
  // 省いた面を、まだ頼んでいない（頼んでできなかった）物。建て替えた物は外す。
  private readonly bare = new Map<Object3D, Ask>();
  // 1 つだけ置いた物に足した、省いた面。遠くの物の分は描かない（frame）。
  private readonly rests = new Map<Object3D, Mesh[]>();
  private readonly middle = new Vector3();
  // 頼んだ省いた面のうち、まだ届いていない数。
  private filling = 0;
  // 町を隠している間に町が変わり、影の絵が古くなったか。
  private shadowsStale = false;
  private started = performance.now();
  private readyAfter: number | undefined;

  // 半透明の材質を付けた物（warm）。
  private readonly spare = new Group();
  // そのシェーダーを、GPU に作ってあるか。
  private warmed = false;

  // 地面の絵が貼れたか。貼れるまでは、呼び出す側の色だけの地面を見せておく。
  paved = false;
  // 町を建て終えて、Worker も GPU も空いているか。
  get built(): boolean { return this.furnished && this.pending === 0; }

  constructor(private readonly scene: Scene, private readonly renderer: WebGLRenderer, private readonly key: DirectionalLight, ground: Groundwork = groundwork()) {
    this.builder = ground.builder;
    // 影の面は、町の形が下向きの面を持たないので、光の当たる側で作る。
    this.materials.solid.shadowSide = FrontSide;
    this.cutMaterials.solid.shadowSide = FrontSide;
    this.cutaway.wrap(this.cutMaterials.solid);
    this.setLights(scene);
    // 端末が描画をいったん止めて戻すと（スマホでほかのアプリに切り替えたときなど）、影の絵と、先に作ったシェーダーは消えている。three.js は作り直さない。
    renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.warmed = false;
      this.refreshShadows();
    });
    // 海はいちばん後に描く。広い面なので、先に描くと、町に隠れるところの色まで計算してしまう。
    this.water.mesh.renderOrder = 2;
    this.root.add(this.water.mesh, this.lamplight.halos, this.ship, this.board, this.tower);
    this.ship.position.set(BERTH[0], 0, BERTH[1]);
    this.ship.rotation.y = Math.PI;
    // 船で着く人を、波で揺らし始める（frame）より前に甲板に立たせるので、高さは初めから決めておく。
    this.hull.position.y = KEEL;
    this.ship.add(this.hull);
    this.movers.push(bob(this.hull, KEEL, 0.5, 1.2, 0.018, 0));
    this.board.position.set(BOARD[0], 0, BOARD[1]);
    this.tower.position.set(TOWER[0], 0, TOWER[1]);
    scene.add(this.root);
    this.aim(NOON.sun);
    this.shine(NOON);
    this.place(() => this.builder("carpet"), data => this.pave(data), [], ground.carpet);
    this.place(() => this.builder("shoreline"), this.water.shore, [], ground.shoreline);
    if (import.meta.env.DEV) {
      // 建て替えを待っている間も、今立っている建物に貼った札だけを読む。
      const workshopSigns: TownScreen["workshopSigns"] = () => {
        const signs: { plot: number; name: string; stage: number }[] = [];
        for (const { standing, sign } of this.slots.values()) {
          if (sign?.parent === standing?.group && sign?.userData.workshop) signs.push(sign.userData.workshop);
        }
        return signs.sort((a, b) => a.plot - b.plot).map(({ name, stage }): [string, number] => [name, stage]);
      };
      Object.assign(window, { townWorld: this.report(), workshopSigns });
    }
  }

  // 工房の一覧と区画が変わったら、変わった区画だけを建て直す。同じ layout なら何もしない。
  // view を渡すと、そこから映る物を先に作る（order.ts）。渡さなければ（建物の中にいるとき）、建物、小物の順に作る。
  sync(layout: Town, shops: readonly Workshop[], view?: View): void {
    if (this.layout === layout) return;
    this.layout = layout;
    const asks: Ask[] = this.asks = [];
    // できなかった物は、次に町が変わったとき（つなぎ直したときも）に頼み直す。毎フレーム頼み直すと、できない間ずっとくり返す。
    if (this.belfryFailed) this.belfryStage = undefined;
    this.belfryFailed = false;
    for (const lot of mapOf(layout, OUTDOOR.id).lots) {
      // 鐘楼の敷地は扉の案内用。形は段が変わったときに別に組み立てる。
      if (lot.name === "鐘楼") continue;
      const plot = plotOf(lot), shop = shops.find(s => s.plot === plot);
      if (shop !== undefined) this.raiseWorkshop(lot, shop);
      else if (lot.built) this.raise(lot);
      else this.reserve(lot);
    }
    for (const again of this.missing.splice(0)) again();
    if (!this.furnished) this.furnish();
    this.asks = undefined;
    const rank = rankFrom(view);
    for (const { start } of asks.map(({ spots, start }) => ({ start, rank: rank(spots) })).sort((a, b) => a.rank - b.rank)) start();
  }

  // 画面に映る物のうち、もう置けた割合（0〜1）。地面が貼れて、映る物が全部届いたら 1。できなかった物は待たないが、地面だけは待つ。
  placed(view: View): number {
    const rank = rankFrom(view), left = [...this.coming].filter(spots => rank(spots) < HIDDEN).length;
    this.most = Math.max(this.most, left);
    if (!this.furnished || !this.paved) return 0;
    return left === 0 ? 1 : 1 - left / this.most;
  }

  // 船の画面（client/loading/）を開けて、町を見せ始める。影の絵は、頼んだ形が全部届いたときに描き直すので、それまでに置けた物の影を、ここで 1 回描く。
  reveal(): void {
    this.refreshShadows();
  }

  // 自分の目線で見る用意をする。斜め上から見えないので省いた面を、今ある物の分は今、これから置く物の分は置いたときに頼む。
  // 前にできなかった物の分も、頼み直す。
  fillIn(view?: View): void {
    this.whole = true;
    const asks = [...this.bare.values()], rank = rankFrom(view);
    this.bare.clear();
    for (const { start } of asks.map(({ spots, start }) => ({ start, rank: rank(spots) })).sort((a, b) => a.rank - b.rank)) start();
  }
  // 町を建て終えて、頼んだ省いた面も全部届いたか。できなかった物は待たない。
  get filledIn(): boolean { return this.whole && this.built && this.filling === 0; }
  // 置いた物 group の、省いた面を頼む口。ask で頼み、届いたら use で足す。届く前に建て替えていたら、使わない。
  private later<T>(group: Object3D, spots: readonly Spot[], ask: () => Promise<T>, use: (packed: T) => void): void {
    const job: Ask = {
      spots,
      start: () => {
        this.filling++;
        void ask().then(packed => { if (group.parent !== null) use(packed); }, (error: unknown) => {
          console.error(error);
          if (group.parent !== null) this.bare.set(group, job);
        }).finally(() => { this.filling--; });
      },
    };
    if (this.whole) job.start();
    else this.bare.set(group, job);
  }
  // 1 つだけ置いた物の、省いた面。片付け（drop）と半透明（fader）は、ほかの部品と同じ group の中の Mesh として受ける。
  private fillStanding({ group }: Standing, spots: readonly Spot[], ask: () => Promise<PackedShape>): void {
    this.later(group, spots, ask, packed => {
      const parts = unpackShape(packed, this.materials).children.filter(part => part instanceof Mesh).map(eyesOnly);
      if (parts.length === 0) return;
      group.add(...parts);
      this.rests.set(group, parts);
    });
  }

  // 鐘楼を、その段の形にする（0〜5）。今と同じ段なら何もしない。形が届いたら差し替わる。
  showBelfry(stage: number): void {
    if (this.belfryStage === stage) return;
    this.belfryStage = stage;
    const spots = [{ x: TOWER[0], z: TOWER[1], width: 6 * VOXELS, depth: 6 * VOXELS, height: TALLEST }];
    this.make(() => this.builder("shape", ["belfry", stage]), packed => {
      if (this.belfryStage !== stage) return;
      if (this.belfry !== undefined) this.drop(this.belfry);
      this.belfry = this.stand(packed, 0, 0, this.tower);
      this.fillStanding(this.belfry, spots, () => this.builder("shape", ["belfry", stage], true));
    }, () => { this.belfryFailed ||= this.belfryStage === stage; }, spots);
  }

  // 船を、地図の上の点 at に動かす。null なら、泊まるところに戻す。毎フレーム呼んでよい。
  // 走っている船の影は出さない。影の絵を描き直すのは、港を出るときと、戻ったときだけにする。
  sail(at: Point | null): void {
    const moored = at === null;
    if (moored) this.ship.position.set(BERTH[0], 0, BERTH[1]);
    else {
      // 町を開いてすぐ船で着くときは、Worker に頼む形がまだない。待つと、人だけが海の上に出るので、ここで作る。
      if (this.hull.children.length === 0) this.launch(packShape(caravel()));
      this.ship.position.copy(worldOf(at));
    }
    if (moored === this.moored) return;
    this.moored = moored;
    this.veil.recheck();
    this.shadeShip();
    this.refreshShadows();
  }

  // 甲板の上の点（船の真ん中から、東へ x、南へ z ボクセル）の、今の場所。
  onDeck(x: number, z: number): Vector3 {
    return this.hull.localToWorld(new Vector3(-x, DECK, -z));
  }

  // 船の形を置く。Worker に頼んだ形が、sail が作ったあとに届いたら、使わない。
  private launch(packed: PackedShape): void {
    if (this.hull.children.length > 0) return;
    // 走っている船は、薄くしない。乗っている人の前には、いつも帆やふちがある。
    const standing = this.stand(packed, 0, 0, this.hull, () => this.moored);
    standing.group.name = "caravel";
    this.fillStanding(standing, AT_BERTH, () => this.builder("shape", ["caravel"], true));
    this.shadeShip();
  }

  // 泊まっている間だけ、船を影の絵に入れる。
  private shadeShip(): void {
    this.hull.traverse(part => {
      if (this.moored) part.layers.enable(CASTER_LAYER);
      else part.layers.disable(CASTER_LAYER);
    });
  }

  // 屋外なら町を見せ、建物の中なら隠す。町の影の絵が、建物の中の物に落ちないようにする。
  show(outdoor: boolean): void {
    this.root.visible = outdoor;
    // 太陽が動いたのと同じフレームで中に入ると、町を隠したまま、空の影の絵を描いてしまう。外に出るまで待たせる。
    if (!outdoor && this.renderer.shadowMap.needsUpdate) {
      this.shadowsStale = true;
      this.renderer.shadowMap.needsUpdate = false;
    }
    if (outdoor && this.shadowsStale) this.refreshShadows();
    this.key.shadow.intensity = outdoor ? 1 : 0;
    this.rim.intensity = outdoor ? this.light.rim : 0;
  }

  // 時刻の光にする。空・霧と、建物の中でも使う光の色と強さは、呼び出す側（client/src/town3d.ts）が替える。
  shine(light: Light): void {
    const moved = !light.sun.equals(this.light.sun);
    this.light = light;
    this.rim.color.copy(light.rimC);
    this.rim.intensity = this.root.visible ? light.rim : 0;
    this.water.shine(light);
    this.lamplight.shine(light);
    for (const materials of [this.materials, this.cutMaterials]) lamps(materials, light.pane);
    this.brighten(this.root);
    if (!moved) return;
    this.aim(light.sun);
    this.refreshShadows();
  }
  // 半透明にした写しは、元の材質とは別に明るさを持つので、置いてある物を見て回る。
  private brighten(root: Object3D): void {
    root.traverse(part => {
      if (!(part instanceof Mesh) || !(part.material instanceof MeshLambertMaterial)) return;
      const glow = GLOW[part.material.name];
      if (glow !== undefined) part.material.emissiveIntensity = glow(this.light);
    });
  }

  // 影の絵を、次のフレームで描き直す。毎フレームは呼ばない。建物の中では町を隠していて影が写らないので、外に出るまで待つ。
  private refreshShadows(): void {
    this.shadowsStale = !this.root.visible;
    if (this.root.visible) this.renderer.shadowMap.needsUpdate = true;
  }

  // from から見て、掲示板の上の点 to が、建物や木の向こうに隠れているか。半透明にしている物は、見えると数える。
  // 掲示板の屋根と柱は数えない。かさは粗い格子なので、見えている面の縁のそばまで、隠れたことになる。
  hidesBoard(from: Vector3, to: Vector3): boolean {
    return this.veil.hides(from, to, this.boardVeiled);
  }

  // 町の地面の高低。eye から見て、丘に開けた穴の中では、穴の底の高さにする。
  reliefFrom(eye: Vector3): Relief {
    return this.cutaway.relief(eye);
  }
  // eye から見た点 at が、丘に開けた穴の中にあって、描かれていないか。
  cutFrom(eye: Vector3, at: Vector3): boolean {
    return this.root.visible && this.cutaway.gone(eye, at);
  }

  // カメラを決めたあと、描く前に、毎フレーム呼ぶ。feet は自分の足元（屋外にいないときと、自分を見せなくてよいときは undefined）。
  // sharp は、自分の目線で見ているときの、ボクセルの形を見分けられる距離。
  frame(camera: PerspectiveCamera, feet: Vector3 | undefined, seconds: number, sharp?: number): void {
    if (!this.root.visible) return;
    if (!this.calm.matches) this.time += seconds;
    this.water.tick(this.time);
    for (const move of this.movers) move(this.time);
    this.veil.update(camera, feet, seconds);
    this.cutaway.update(camera, feet, seconds);
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const moved = !this.view.equals(this.seen);
    if (moved) this.frustum.setFromProjectionMatrix(this.seen.copy(this.view));
    for (const scatter of this.scatters) scatter.cull(this.frustum, moved, sharp === undefined ? undefined : { eye: camera.position, sharp });
    // 軒の下などの省いた面は、遠くではほとんど線にしか見えない。
    if (sharp !== undefined) for (const parts of this.rests.values()) for (const part of parts) {
      const { center, radius } = part.geometry.boundingSphere!;
      part.visible = part.localToWorld(this.middle.copy(center)).distanceTo(camera.position) - radius < sharp;
    }
    if (this.pending === 0 && this.slots.size > 0 && !this.warmed) this.warm(camera);
  }

  // 半透明の材質は、元とは別のシェーダーになる。初めて建物の後ろに立ったときに画面が止まらないように、町を置き終えたところで作り、持っておく。
  // 描かないので、scene には入れない。
  private warm(camera: PerspectiveCamera): void {
    if (this.spare.children.length === 0) this.fillSpare();
    // 1 つも建てられなかった。何かが建つまで待つ。
    if (this.spare.children.length === 0) return;
    this.warmed = true;
    this.renderer.compile(this.spare, camera, this.scene);
    // 掲示板に寄ったときに重ねる面（client/src/display3d/news-board.ts）も、押したときに画面が止まらないように、先に作っておく。
    this.renderer.compile(this.board, camera, this.scene);
    // 昼に開いた町で、日が暮れて灯りがともるときも同じ。
    this.renderer.compile(this.lamplight.halos, camera, this.scene);
  }
  private fillSpare(): void {
    // 建物の材質ごとに 1 つと、文字の面を 1 つ
    const kinds = new Map<Material | "sign", Mesh<BufferGeometry, Material>>(), own: readonly Material[] = Object.values(this.materials);
    for (const { standing } of this.slots.values()) standing?.group.traverse(part => {
      if (!(part instanceof Mesh)) return;
      const mesh = part as Mesh<BufferGeometry, Material>;
      kinds.set(own.includes(mesh.material) ? mesh.material : "sign", mesh);
    });
    // 材質を捨てるとシェーダーも片付けられるので、材質だけを持っておく。建て替えた建物の形と文字の絵を持ち続けないよう、代わりの物を付ける。
    // three.js は、形が持つ属性の種類でもシェーダーを分けるので、代わりの形にも同じ属性を持たせる。
    const blank = new DataTexture(new Uint8Array(4), 1, 1);
    blank.colorSpace = SRGBColorSpace;
    for (const { geometry, material } of kinds.values()) {
      const faint = faintOf(material, 1), point = new BufferGeometry();
      for (const [name, { itemSize, normalized }] of Object.entries(geometry.attributes)) point.setAttribute(name, new BufferAttribute(new Float32Array(itemSize), itemSize, normalized));
      if (faint instanceof MeshLambertMaterial && faint.map !== null) faint.map = faint.emissiveMap = blank;
      this.spare.add(new Mesh(point, faint));
    }
  }

  // 町の光の置き方。空のドームと雲は作らない: カメラは画面の上の端でも 15 度見下ろすので、どこを向いても空は映らない（shape.test.ts）。
  // 掲示板に寄ったときだけは水平に見るので空が映り、背景の色（client/src/town3d.ts）がそのまま空になる。
  private setLights(scene: Scene): void {
    const { key, rim, renderer } = this, { shadow } = key;
    key.target.position.copy(CENTER);
    rim.position.set(0.5, 0.5, -1);
    scene.add(key.target, rim);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    key.castShadow = true;
    shadow.mapSize.set(SHADOW_PX, SHADOW_PX);
    shadow.radius = 1.5;
    shadow.bias = -0.0004;
    shadow.normalBias = 0.8;
    shadow.camera.layers.set(CASTER_LAYER);
  }
  // 主の光を、sun の向きから当てる。影の絵には、光の側から見て、町がちょうど入る範囲を写す。
  private aim(sun: Vector3): void {
    const { key } = this, eye = key.shadow.camera;
    key.position.copy(sun).multiplyScalar(SUN_FAR).add(CENTER);
    eye.position.copy(key.position);
    eye.lookAt(CENTER);
    eye.updateMatrixWorld();
    const seen = [0, SIZE].flatMap(x => [-10, TALLEST].flatMap(y => [0, SIZE].map(z => new Vector3(x, y, z).applyMatrix4(eye.matrixWorldInverse))));
    const range = (axis: "x" | "y" | "z") => [Math.min(...seen.map(p => p[axis])), Math.max(...seen.map(p => p[axis]))] as const;
    const [left, right] = range("x"), [bottom, top] = range("y"), [far, near] = range("z");
    Object.assign(eye, { left, right, bottom, top, near: -near - 10, far: -far + 10 });
    eye.updateProjectionMatrix();
  }

  // 形を 1 つ頼み、届いたら use で置く。できなければ failed を呼ぶ。spots は、置く場所。
  private make<T>(ask: () => Promise<T>, use: (result: T) => void, failed?: () => void, spots: readonly Spot[] = []): void {
    if (this.pending++ === 0) this.started = performance.now();
    // 同じ場所に 2 つ頼むこともあるので、頼むごとに別の印にする。
    const coming = [...spots];
    this.coming.add(coming);
    const start = () => void ask().then(use, (error: unknown) => {
      console.error(error);
      failed?.();
    }).finally(() => {
      this.coming.delete(coming);
      if (--this.pending > 0) return;
      this.readyAfter = performance.now() - this.started;
      this.refreshShadows();
    });
    if (this.asks === undefined) start();
    else this.asks.push({ spots, start });
  }

  // 町が変わっても替わらない物を頼む。できなければ、次に町が変わったとき（つなぎ直したときも）に頼み直す。asked は、もう頼んであるもの。
  private place<T>(ask: () => Promise<T>, use: (result: T) => void, spots?: readonly Spot[], asked?: Promise<T>): void {
    this.make(asked === undefined ? ask : () => asked, use, () => { this.missing.push(() => this.place(ask, use, spots)); }, spots);
  }

  // 町が変わっても替わらない物を置く。
  private furnish(): void {
    const { builder, materials } = this;
    this.furnished = true;
    this.place(() => builder("shape", ["board"]), packed => { this.boardVeiled = this.stand(packed, 0, 0, this.board).veiled; }, [{ x: BOARD[0], z: BOARD[1], width: 4 * VOXELS, depth: 2 * VOXELS, height: 90 }]);
    if (this.hull.children.length === 0) this.place(() => builder("shape", ["caravel"]), packed => this.launch(packed), AT_BERTH);
    for (const { recipe, at, shadow = true, veil = false, cut = false } of scattered()) this.scatter(recipe, at, { shadow, veil, cut });
    BOATS.forEach(([kind, at], i) => this.place(() => builder("shape", ["boat", kind]), packed => {
      const standing = this.stand(packed, at[0], at[2]), { group } = standing;
      this.fillStanding(standing, [small(at[0], at[2])], () => builder("shape", ["boat", kind], true));
      group.rotation.y = at[3] ?? 0;
      this.movers.push(bob(group, at[1], 0.8 + (i % 3) * 0.15, 1, 0.05, i + 1));
    }, [small(at[0], at[2])]));
    const lines = new Group(), along = BUNTINGS.map(({ at: [x, , z] }) => ({ x, z, width: 2 * BUNTING.length, depth: 2 * BUNTING.length, height: BUNTING.height }));
    // 旗の 1 本分の形を、張る場所の全部に写す。
    const hang = (shape: Group, dress: (line: Mesh) => void) => {
      for (const { at: [x, y, z, turn = 0], stretch } of BUNTINGS) for (const part of shape.children) if (part instanceof Mesh) {
        const line = part.clone();
        line.position.set(x, y, z);
        line.rotation.y = turn;
        line.scale.x = stretch;
        dress(line);
        lines.add(line);
      }
    };
    this.root.add(lines);
    this.place(() => builder("shape", ["bunting", BUNTING.length, BUNTING.sag]), packed => {
      hang(unpackShape(packed, materials), line => line.layers.enable(CASTER_LAYER));
      this.later(lines, along, () => builder("shape", ["bunting", BUNTING.length, BUNTING.sag], true, BUNTING.height), packed => hang(unpackShape(packed, materials), eyesOnly));
    }, along);
    // 町の外の丘と、そこに立つ家と木。家と木の場所は丘と一緒に届くが、形は場所によらないので、丘と一緒に頼んでおく。
    const farHouse = HOUSES.map((mat, i) => ["farHouse", mat, i] as const), farTree = TREES.map(i => ["farTree", i] as const);
    const shapes = (recipes: readonly Recipe[]) => Promise.all(recipes.map(recipe => builder("shape", recipe)));
    this.place(() => Promise.all([
      builder("outskirts"), builder("turf"), shapes(farHouse), shapes(farTree),
    ]), ([{ blocks, homes, trees }, turfPixels, farHouses, farTrees]) => {
      const map = new DataTexture(turfPixels, TURF, TURF);
      map.wrapS = map.wrapT = RepeatWrapping;
      crisp(map);
      const grass = new MeshLambertMaterial({ map, vertexColors: true }), cut = this.cutaway.wrap(grass.clone());
      for (const { cliff, position, normal, uv, color: tone, index } of blocks) {
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(position, 3));
        g.setAttribute("normal", new BufferAttribute(normal, 4, true));
        g.setAttribute("uv", new BufferAttribute(uv, 2));
        g.setAttribute("color", new BufferAttribute(tone, 3));
        g.setIndex(new BufferAttribute(index, 1));
        this.root.add(new Mesh(g, cliff ? cut : grass));
      }
      for (const [recipes, kinds, at] of [[farHouse, farHouses, homes], [farTree, farTrees, trees]] as const) kinds.forEach((packed, i) => this.spread(recipes[i]!, packed, at.filter((_, k) => k % kinds.length === i), { shadow: false, veil: true, cut: false }));
    });
    this.fly();
    this.smoke();
  }

  // 地面。海でないマスに、1 画素 = 1 ボクセルの絵を貼る。
  private pave(data: Uint8Array<ArrayBuffer>): void {
    const map = new DataTexture(data, SIZE, SIZE);
    map.colorSpace = SRGBColorSpace;
    crisp(map);
    const { hill, low } = strips();
    this.lay([...low, ...cellar()], this.lamplight.lit(new MeshLambertMaterial({ map })));
    this.lay(hill, this.cutaway.wrap(new MeshLambertMaterial({ map })));
    this.paved = true;
  }
  private lay(list: readonly Strip[], material: Material): void {
    const position = new Float32Array(list.length * 12), uv = new Float32Array(list.length * 8), normal = new Int8Array(list.length * 16), index: number[] = [];
    list.forEach(([x, y, w, level], i) => {
      [[x, y], [x, y + 1], [x + w, y + 1], [x + w, y]].forEach(([a = 0, b = 0], k) => {
        position.set([(a / TILES) * SIZE, level, (b / TILES) * SIZE], (i * 4 + k) * 3);
        uv.set([a / TILES, b / TILES], (i * 4 + k) * 2);
        normal.set([0, 127, 0, 0], (i * 4 + k) * 4);
      });
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(position, 3));
    g.setAttribute("uv", new BufferAttribute(uv, 2));
    g.setAttribute("normal", new BufferAttribute(normal, 4, true));
    g.setIndex(index);
    const ground = new Mesh(g, material);
    ground.receiveShadow = true;
    // 地面は、建物や人のあと、海の前に描く。
    ground.renderOrder = 1;
    this.root.add(ground);
  }

  // 同じ形を、at の全部に置く。
  private scatter(recipe: Recipe, at: readonly Placement[], options: { shadow: boolean; veil: boolean; cut: boolean }): void {
    if (at.length === 0) return;
    this.place(() => this.builder("shape", recipe), packed => this.spread(recipe, packed, at, options), at.map(([x, , z]) => small(x, z)));
  }
  private spread(recipe: Recipe, packed: PackedShape, at: readonly Placement[], { shadow, veil, cut }: { shadow: boolean; veil: boolean; cut: boolean }): void {
    const scatter = new Scatter(unpackShape(packed, cut ? this.cutMaterials : this.materials), packed.bulk, at, { shadow });
    this.root.add(scatter.group);
    this.scatters.push(scatter);
    // 丘の穴は自分の目線では開けないので、どれもふつうの材質でよい。
    const { materials } = this;
    this.later(scatter.group, at.map(([x, , z]) => small(x, z)), () => this.builder("around", recipe), ({ near, far, coarse }) => scatter.fillIn(unpackShape(near, materials), far && unpackShape(far, materials), coarse));
    if (veil) for (const thing of scatter.veiled) this.veil.add(thing);
  }

  // 物を 1 つ、parent の中の (x, z) に置く。町にじかに置くときは、地面の上。hides が false の間は、自分を隠しても半透明にしない。
  private stand(packed: PackedShape, x: number, z: number, parent: Group = this.root, hides: () => boolean = () => true): Standing {
    const group = new Group(), shape = unpackShape(packed, this.materials), bounds = boundsOf(shape), a = new Vector3(), b = new Vector3();
    for (const part of [...shape.children]) {
      part.layers.enable(CASTER_LAYER);
      group.add(part);
    }
    group.position.set(x, parent === this.root ? floorAt(x, z) : 0, z);
    parent.add(group);
    const veiled: Veiled = {
      // 物も親も動く（船）ので、当たるかを調べるときの場所で決める。
      get center() { return group.localToWorld(bounds.center.clone()); },
      radius: bounds.radius,
      blockedAt: (from, to) => (hides() ? blockedAt(packed.bulk, group.worldToLocal(a.copy(from)), group.worldToLocal(b.copy(to))) : null),
      // 掲示板の文字のように、親にじかに付けた物も一緒に薄くする。
      fade: fader(parent === this.root ? group : parent),
    };
    this.veil.add(veiled);
    return { group, veiled };
  }
  private drop({ group, veiled }: Standing): void {
    this.bare.delete(group);
    this.rests.delete(group);
    veiled.fade(1);
    this.veil.remove(veiled);
    group.removeFromParent();
    for (const part of group.children) if (part instanceof Mesh) part.geometry.dispose();
  }

  // 建っている建物
  private raise(lot: Lot): void {
    const recipe = BUILDINGS[lot.name];
    if (recipe === undefined) throw new Error(`建っている ${lot.name} の形がない（places.ts の BUILDINGS）`);
    this.fill(lot, lot.name, "", rest => this.builder("shape", recipe, rest), () => undefined);
  }
  // 建設予定地
  private reserve(lot: Lot): void {
    this.fill(lot, "site", lot.name, rest => this.builder("site", lot.width, lot.height, rest), () => {
      const sign = siteLabel(plotOf(lot) === null ? lot.name : "工房"), [x, z] = siteBoardAt(lot.width, lot.height);
      sign.position.set(x, 0, z);
      return sign;
    });
  }
  private raiseWorkshop(lot: Lot, shop: Workshop): void {
    const { plot, kind, stage, color: guild, name, progress } = shop, west = isWestWorkshop(lot);
    // 壁の色は、見本と同じ並びで区画ごとに決める
    const style = { kind: kind === "PJ" ? "shop" : "shed", level: stage, mat: (["ochre", "mist", "rose", "sage"] as const)[((plot - 1) >> 1) % 4]!, seed: plot + 1 } as const;
    this.fill(lot, JSON.stringify([style, guild]), JSON.stringify([name, kind, stage, progress]), rest => this.builder("workshop", style, guild, west, rest), () => workshopLabel(shop));
  }
  // 区画に、shape の形を建てて、label の文字を貼る。shape と label は中身の印で、前と同じならそのままにする。build に true を渡すと、省いた面だけを頼む。
  private fill(lot: Lot, shape: string, label: string, build: (rest: boolean) => Promise<PackedShape>, write: () => Sign): void {
    const slot: Slot = this.slots.get(lot.name) ?? { shape: "", label: "", write, asked: 0, stood: 0 };
    this.slots.set(lot.name, slot);
    const relabel = () => {
      // 半透明のままだと、外す文字の元の材質が残り、新しい文字だけが濃く出る。いったん元の濃さに戻し、貼り替えてから薄くし直す。
      const { standing } = slot, opacity = standing === undefined ? 1 : this.veil.opacity(standing.veiled);
      if (opacity < 1) standing?.veiled.fade(1);
      if (slot.sign !== undefined) {
        slot.sign.removeFromParent();
        dropLabel(slot.sign);
      }
      slot.sign = slot.write();
      if (slot.sign !== undefined) {
        this.brighten(slot.sign);
        standing?.group.add(slot.sign);
      }
      if (opacity < 1) standing?.veiled.fade(opacity);
    };
    const fresh = slot.shape !== shape, renamed = slot.label !== label;
    slot.label = label;
    slot.write = write;
    if (!fresh) {
      // 形がまだ届いていなければ、届いたときに今の文字を貼る。
      if (renamed && slot.stood === slot.asked) relabel();
      return;
    }
    slot.shape = shape;
    const turn = ++slot.asked;
    const [x, z] = centerOf(lot), spots = [{ x, z, width: lot.width * VOXELS, depth: lot.height * VOXELS, height: TALLEST }];
    this.make(() => build(false), packed => {
      // 作っている間に、別の形を頼んだ
      if (slot.asked !== turn) return;
      if (slot.standing !== undefined) this.drop(slot.standing);
      slot.standing = this.stand(packed, x, z);
      this.fillStanding(slot.standing, spots, () => build(true));
      slot.stood = turn;
      relabel();
      // できなければ、次に町が変わったときに頼み直す。
    }, () => { if (slot.asked === turn) slot.shape = ""; }, spots);
  }

  // 港の上を回る鴎
  private fly(): void {
    ([true, false] as const).forEach(up => this.place(() => this.builder("shape", ["gull", up]), packed => {
      const [part] = unpackShape(packed, this.materials).children;
      if (!(part instanceof Mesh)) return;
      const birds = new InstancedMesh(part.geometry, part.material, GULLS.length), m = new Matrix4();
      birds.frustumCulled = false;
      this.root.add(birds);
      this.movers.push(t => {
        let n = 0;
        GULLS.forEach(([x, z, r, y, speed], i) => {
          // 少し羽ばたいては、羽を広げて滑る
          const flap = (t * 3 + i) % 4 < 1.6 && (Math.floor(t * 7 + i) & 1) === 0, turn = t * speed + i * 2.1;
          if (flap !== up) return;
          birds.setMatrixAt(n++, m.makeRotationY(-turn).setPosition(x + Math.cos(turn) * r, y + Math.sin(turn * 2.3) * 14, z + Math.sin(turn) * r * 0.8));
        });
        birds.count = n;
        birds.instanceMatrix.needsUpdate = true;
      });
    }));
  }
  // 煙突の煙。見本の色 #e8e4e0 は design-tokens にないので、いちばん近い霧色の漆喰の段で代える。
  private smoke(): void {
    const puffs = 9, material = new MeshLambertMaterial({ color: color("mist:3"), transparent: true, opacity: 0.55 });
    const cloud = new InstancedMesh(new BoxGeometry(), material, SMOKE.length * puffs), m = new Matrix4();
    cloud.frustumCulled = false;
    this.smokeCloud.add(cloud);
    this.root.add(this.smokeCloud);
    this.movers.push(t => {
      SMOKE.forEach(([x, y, z], i) => {
        for (let k = 0; k < puffs; k++) {
          const a = (t * 0.11 + k / puffs + i * 0.37) % 1, s = (3 + a * 9) * (a > 0.8 ? (1 - a) * 5 : 1);
          cloud.setMatrixAt(i * puffs + k, m.makeScale(s, s, s).setPosition(x + Math.round(a * a * 34 + Math.sin(k * 3 + a * 5) * 3), y + a * 64, z + Math.round(Math.sin(k * 5) * 3)));
        }
      });
      cloud.instanceMatrix.needsUpdate = true;
    });
  }

  // 確かめるときに読むもの（scripts/check-town3d.ts）。開発中だけ window.townWorld に置く。
  private report() {
    // 中身ごと、本番の組み立てから抜く。
    if (!import.meta.env.DEV) return {};
    const near = (x: number, z: number, thing: Veiled) => Math.hypot(thing.center.x - x, thing.center.z - z);
    return {
      // 町に出ている船の数と、船の真ん中のマスと、船が港に泊まっているか。
      ship: () => {
        let count = 0;
        this.scene.traverseVisible(({ name }) => { if (name === "caravel") count++; });
        return { count, at: { x: this.ship.position.x / VOXELS - 0.5, y: this.ship.position.z / VOXELS - 0.5 }, moored: this.moored };
      },
      // 頼んだ形が全部置けたか。置けたら、組み立てにかかったミリ秒（まだなら null）。
      ready: () => (this.pending === 0 ? (this.readyAfter ?? null) : null),
      // 塗ってある、窓の灯りと、街灯のにじみ（出していなければ 0）と、光だまりの明るさ。
      glow: () => ({ pane: this.materials.pane.emissiveIntensity, ...this.lamplight.painted() }),
      // 区画ごとの、建っている物。shape は建て方の印、at は真ん中（ボクセル）、opacity は濃さ。
      lots: () => [...this.slots].map(([name, { shape, standing }]) => ({
        name, shape, at: standing === undefined ? null : [standing.group.position.x, standing.group.position.z], opacity: standing === undefined ? null : this.veil.opacity(standing.veiled),
      })),
      belfry: () => ({ stage: this.belfryStage, standing: this.belfry !== undefined, opacity: this.belfry === undefined ? null : this.veil.opacity(this.belfry.veiled) }),
      // 丘に、自分を見せる穴が開いているか。
      hole: () => this.cutaway.open,
      // 作ったシェーダーの数。半透明にしたときに増えると、画面が一瞬止まる。
      programs: () => this.renderer.info.programs?.length ?? 0,
      // 半透明になっている物の数と、いちばん近いものまでの距離。
      faint: (x: number, z: number) => this.veil.faintThings().map(thing => Math.round(near(x, z, thing))).sort((a, b) => a - b),
    };
  }
}

// 1 画素 = 1 ボクセルの絵。近くでは画素の角を立て、遠くではちらつかないようにならす。
function crisp(map: DataTexture): void {
  map.magFilter = NearestFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
}
// 水に浮かぶ物の揺れ。y は揺れの真ん中の高さ
function bob(group: Group, y: number, speed: number, rise: number, roll: number, i: number): (t: number) => void {
  return t => {
    group.position.y = y + Math.sin(t * speed + i) * rise;
    group.rotation.z = Math.sin(t * speed * 0.8 + i * 2) * roll;
  };
}
