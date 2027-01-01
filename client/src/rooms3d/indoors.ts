import { type MapId, type Tile, type TownMap, type Workshop, workshopId } from "@nutmeg/shared";
import type { Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { type Light, NOON } from "../daylight";
import { makeBuilder } from "../town3d-world/builder";
import { lantern } from "./lantern";
import { type PackedPart, type PackedRoom, type RoomOrder, packRoom } from "./pack";
import { type Look, Room } from "./room";
import { RoomShaders } from "./shaders";
import "./indoors.css";

// 自分のいる部屋を 1 つだけ出す。扉をくぐったその場で出せるように、行き先に近い部屋を Worker で先に組み立てておく。
// 間に合わなかったら、できるまで画面を暗いまま隠し（waiting）、できたら、扉の明暗（client/src/display3d/door-fade.ts）で明るくする。

// 先に組み立てる部屋の数。自分の行き先に近い扉から数える。
const AHEAD = 2;
// 組み立てた頂点を覚えておく部屋の数。AHEAD より多くして、同じ部屋を何度も組み立て直さないようにする。GPU には、今いる部屋だけを載せる。
// 頂点は、いちばん大きい闘技場で 10.4 MB、次の酒場で 5.1 MB。
const KEPT = 4;
// 入ってからの上限（ms）。重い部屋を Worker と画面の両方で組み立てないよう、返事は長めに待つ。
export const BUILD_LIMIT = 30_000;
const SHADER_LIMIT = 4000;
// 自分の目線で入るとき、部屋を出せるようになってから、天井と下向きの面を待つ上限（ms）。
const EXTRAS_LIMIT = 1000;

// どの部屋か。key は形の印で、同じなら形も同じ。
type Order = { readonly key: string; readonly room: RoomOrder };
function orderOf(id: MapId, workshops: readonly Workshop[]): Order | undefined {
  if (id === "harbor-office") return { key: id, room: "office" };
  if (id === "belfry") return { key: id, room: "belfry" };
  if (id === "arena") return { key: id, room: "arena" };
  if (id === "tavern") return { key: id, room: "tavern" };
  if (id === "library") return { key: id, room: "library" };
  if (id === "market") return { key: id, room: "market" };
  const shop = workshops.find(({ plot }) => workshopId(plot) === id);
  return shop && { key: [id, shop.name, shop.kind, shop.color, shop.members, shop.stage].join("\n"), room: shop };
}

// 頼んだ部屋。packed は届いた頂点。lost は、Worker で組み立てられなかった。
// extras は、自分の目線で足す天井と下向きの面。refused は、それを組み立てられなかった（上からの見え方に戻すまで、頼み直さない）。
type Kept = { readonly room: RoomOrder; packed?: PackedRoom; lost?: true; extras?: PackedPart[]; fetching?: boolean; refused?: boolean };

export class Rooms {
  // 町を組み立てる Worker とは分ける。町に入ってすぐは、そちらに仕事がたまっていて、部屋の番がなかなか来ない。
  private readonly builder = makeBuilder(1);
  // 天井と下面の完成を次の部屋が待たないようにする。初めて必要になったときに起動する。
  private readonly extraBuilder = makeBuilder(1);
  private busy = false;
  private readonly shaders: RoomShaders;
  private readonly shade = document.createElement("div");
  // 新しく使ったものほど後ろ。
  private readonly kept = new Map<string, Kept>();
  private light = NOON;
  // 今いるマップと行き先（show に前に渡されたもの）。
  private map: TownMap | undefined;
  private goal: Tile | undefined;
  // 自分のいる部屋と、入った時刻。ready は、天井と下向きの面のほかがそろった時刻。屋外では undefined。
  private wanted: (Order & { readonly id: MapId; readonly since: number; ready?: number | undefined }) | undefined;
  // 今出している部屋。waited は、入ってから出すまでにかかった時間（ms）。
  private shown: { readonly id: MapId; readonly key: string; readonly room: Room; readonly waited: number; readonly entry: Kept } | undefined;

  // others は、部屋の中でも描く物（住人）。parent には、扉の幕より後に作って、幕の上に重ねる。
  constructor(parent: HTMLElement, renderer: WebGLRenderer, camera: PerspectiveCamera, private readonly scene: Scene, others: Object3D) {
    this.shaders = new RoomShaders(renderer, camera, scene, others);
    this.shade.className = "room-shade";
    this.shade.innerHTML = lantern();
    this.shade.hidden = true;
    parent.append(this.shade);
  }

  // 自分のいる部屋がまだ出せない。この間は、画面を隠しているので、町を描かなくてよい。
  get waiting(): boolean {
    return this.wanted !== undefined && this.shown === undefined;
  }

  // 確かめるときに読む。出している部屋が、今の町の形と同じか（中にいる間に段が上がり、前の形を出している間は false）。屋外では true。
  get current(): boolean {
    return this.wanted?.key === this.shown?.key;
  }

  // 毎フレーム、カメラを置く前に呼ぶ。map は自分のいるマップ（町の地図が替わったら新しいもの）、goal は自分の道の終わりのマス
  // （undefined の間は、行き先の部屋を先に組み立てない）。
  // whole は、自分の目線で見ているか。天井と下向きの面も先に組み立て、そろうのを少しだけ待って出す。
  // 部屋のないマップ（屋外）なら false を返す。
  show(map: TownMap, goal: Tile | undefined, workshops: readonly Workshop[], waitingOutside = false, whole = false): boolean {
    const moved = goal?.x !== this.goal?.x || goal?.y !== this.goal?.y;
    if (map !== this.map) this.enter(map, workshops);
    if (map !== this.map || moved) this.prepare(map, goal, workshops);
    this.startNext();
    if (whole) this.fetchNext();
    this.map = map;
    this.goal = goal;
    this.shaders.warm();
    this.settle(whole);
    this.shade.hidden = !this.waiting && !waitingOutside;
    return this.wanted !== undefined;
  }

  // 時刻の光にする。次に出す部屋も、この光で出す。
  shine(light: Light): void {
    this.light = light;
    this.shown?.room.shine(light);
  }

  // カメラを置いたあとに、毎フレーム呼ぶ。me は自分の足元のあたり。whole は、自分の目線で見ているか。カメラが天井より下にある間は、壁を消さず、天井を出す。
  look(eye: Vector3, me: Vector3, whole = false): void {
    if (!this.shown) return;
    const { entry, room } = this.shown;
    if (!whole) entry.refused = false;
    if (whole && !room.extended) {
      // 返事は頼んだ形のキャッシュにだけ保存する。退室・建て替えの後に古い部品を載せない。
      if (entry.extras) room.extend(entry.extras);
      else this.fetch(entry);
    }
    room.look(eye, me, whole && room.under(eye));
  }

  // 天井と下向きの面を、まだなければ頼む。
  private fetch(entry: Kept): void {
    if (entry.extras || entry.fetching || entry.refused) return;
    entry.fetching = true;
    this.extraBuilder("roomExtras", entry.room).then(parts => { entry.extras = parts; }, (error: unknown) => {
      console.error(error);
      entry.refused = true;
    }).finally(() => { entry.fetching = false; });
  }
  // 本体と同じ順（今いる部屋、行き先に近い部屋）に、1 件ずつ頼む。
  private fetchNext(): void {
    const kept = [...this.kept.values()], current = this.wanted && this.kept.get(this.wanted.key);
    if (kept.some(({ fetching }) => fetching)) return;
    const next = [...(current ? [current] : []), ...kept.reverse().slice(0, AHEAD)].find(({ extras, refused }) => !extras && !refused);
    if (next) this.fetch(next);
  }

  get extrasReady(): boolean {
    return this.shown?.room.extended ?? false;
  }

  // 確かめるときに読む。今出している部屋の、壁と仕切りの見せ方・自分の体の見えている割合・天井・入ってから出すまでにかかった時間（ms）・塗ってある光。屋外と、出せるのを待っている間は null。
  drawn(eye: Vector3, me: Vector3): { readonly looks: readonly Look[]; readonly seen: number; readonly lid: Room["lid"]; readonly waited: number; readonly light: ReturnType<Room["painted"]> } | null {
    return this.shown === undefined ? null : { looks: this.shown.room.looks(), seen: this.shown.room.seen(eye, me), lid: this.shown.room.lid, waited: this.shown.waited, light: this.shown.room.painted() };
  }

  // 確かめるときに読む。id の部屋に入ったら、その場で出せるか。
  prepared(id: MapId, workshops: readonly Workshop[]): boolean {
    const order = orderOf(id, workshops), packed = order && this.kept.get(order.key)?.packed;
    return packed !== undefined && this.shaders.ready(packed.glows.length);
  }

  private enter(map: TownMap, workshops: readonly Workshop[]): void {
    const order = orderOf(map.id, workshops), { wanted } = this;
    // 暗いまま待っている間に町の地図が替わっても、待つ時間は入ったときから数える。
    const since = this.waiting && wanted?.id === map.id ? wanted.since : performance.now();
    const ready = wanted?.key === order?.key ? wanted?.ready : undefined;
    this.wanted = order && { ...order, id: map.id, since, ready };
    if (order !== undefined) this.keep(order);
    // 中にいる間に形が変わった（工房の段が上がった）ときは、新しい形ができるまで、前の形を出しておく。
    if (this.shown?.id !== map.id) this.clear();
  }

  // 近い部屋ほど後に覚えて、先に組み立てる。
  private prepare(map: TownMap, goal: Tile | undefined, workshops: readonly Workshop[]): void {
    if (goal === undefined) return;
    const doors = map.doors.map(({ tile, to }) => ({ order: orderOf(to.map, workshops), far: Math.hypot(tile.x - goal.x, tile.y - goal.y) }));
    const nearest = new Map<string, Order>();
    for (const { order } of doors.sort((a, b) => a.far - b.far)) {
      if (order) nearest.set(order.key, order);
      if (nearest.size === AHEAD) break;
    }
    for (const order of [...nearest.values()].reverse()) this.keep(order);
  }

  // 部屋の頂点を覚えておく。まだなければ startNext が Worker に頼む。前にできなかったものは、画面の側でも組み立てていなければ、頼み直す。
  private keep({ key, room }: Order): void {
    const old = this.kept.get(key), entry: Kept = old === undefined || (old.lost && old.packed === undefined) ? { room } : old;
    this.kept.delete(key);
    this.kept.set(key, entry);
    for (const oldest of this.kept.keys()) {
      if (this.kept.size <= KEPT) break;
      this.kept.delete(oldest);
    }
    // 形は覚えていても、描画がいったん止まって戻ると、シェーダーは消えている。
    if (entry.packed !== undefined) this.shaders.ready(entry.packed.glows.length);
  }

  // Worker に渡すのは 1 件ずつ。今いる部屋、いまの行き先に近い部屋の順にする。
  private startNext(): void {
    if (this.busy) return;
    const current = this.wanted && this.kept.get(this.wanted.key);
    const pending = (entry: Kept) => !entry.packed && !entry.lost;
    const entry = current && pending(current) ? current : [...this.kept.values()].reverse().find(pending);
    if (!entry) return;
    this.busy = true;
    this.builder("room", entry.room).then(packed => {
      entry.packed ??= packed;
      this.shaders.ready(packed.glows.length);
    }, (error: unknown) => {
      console.error(error);
      entry.lost = true;
    }).finally(() => {
      this.busy = false;
      this.startNext();
    });
  }

  // 自分のいる部屋を、できていれば出す。
  private settle(whole: boolean): void {
    const { wanted, shown } = this;
    if (wanted === undefined || wanted.key === shown?.key) return;
    const waited = performance.now() - wanted.since, entry = this.kept.get(wanted.key)!;
    // Worker でできなかったか、返事が来ない。
    if (entry.lost || waited >= BUILD_LIMIT) entry.packed ??= packRoom(wanted.room);
    if (entry.packed === undefined || !(this.shaders.ready(entry.packed.glows.length) || waited >= SHADER_LIMIT)) return;
    wanted.ready ??= performance.now();
    if (whole && !entry.extras && !entry.refused && performance.now() - wanted.ready < EXTRAS_LIMIT) return;
    this.clear();
    this.shown = { id: wanted.id, key: wanted.key, room: new Room(entry.packed, this.light), waited, entry };
    this.scene.add(this.shown.room.group);
  }

  private clear(): void {
    if (this.shown === undefined) return;
    this.scene.remove(this.shown.room.group);
    this.shown.room.dispose();
    this.shown = undefined;
  }
}
