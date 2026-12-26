import { OUTDOOR, type Placed, type Point, TOWN, type Tile, tileAhead } from "@nutmeg/shared";
import { Mesh, type Scene, type Vector3 } from "three";
import type { TownConnection } from "../connection";
import type { Aboard } from "../people3d/people";
import { type Arrival, SAIL_MS, STEP_MS, arrivalAt } from "../ship";
import { worldOf } from "../view3d";
import { type VoxelGroup, createMaterials, solidify } from "../voxel/grid";
import { caravel } from "./caravel";

// 初めて町に来た人が、船で港に着くところ。船と自分がいつどこにいるかは、2D の町と同じ client/src/ship.ts が決める。
// ここでは、船の形を動かし、自分を甲板に立たせて、船着場に降ろす。
// 港には、いつも同じ形の船が泊まっている（client/src/town3d-world/）。着く途中だけそれを隠し、降りたら入れ替えるので、2D の町と違って船は帰らない。

// 船の底から水面までと、水面の高さ（client/src/town3d-world/ の海）。
const DRAFT = 9;
const SEA_LEVEL = -9;
// 甲板の上の面。
const DECK = SEA_LEVEL - DRAFT + 20;
// 甲板の上で立つところ。船の真ん中から、東へ 10、北へ 15 ボクセル。帆柱と帆・船室・荷に重ならず、船着場の側になる。
const STAND = { x: 10, z: -15 };
// 船着場へ降りるときに、跳び上がる高さ。
const HOP = 6;

// 船に乗り始めてから elapsed ms の、自分の足元。you と landing は、船と降りるマスの、地図の上の点。
export function aboardAt(elapsed: number, you: Point, landing: Tile): Aboard {
  const step = Math.min(1, Math.max(0, (elapsed - SAIL_MS) / STEP_MS)), left = 1 - step;
  const feet = worldOf(you, DECK * left + HOP * 4 * step * left);
  feet.x += STAND.x * left;
  feet.z += STAND.z * left;
  return { feet, heading: step === 0 ? undefined : Math.atan2(landing.x - you.x, landing.y - you.y) };
}

export class ShipArrival {
  private startedAt: number | undefined;
  private arrival: Arrival | null = null;
  private ship: VoxelGroup | undefined;
  private readonly materials = createMaterials();

  // moor は、港に泊まっている船を出す（true）か隠す（false）か。
  constructor(private readonly scene: Scene, private readonly town: TownConnection, private readonly moor: (moored: boolean) => void) {}

  // 毎フレーム、人を動かす前に呼ぶ。自分が船の上にいる間は、その足元を返す。
  sail(me: Placed | undefined, now: number): Aboard | null {
    if (me === undefined) return null;
    if (this.town.takeArrivalByShip()) {
      // 形を作るのにかかる時間は、船の動きに数えない。
      this.launch();
      this.startedAt = Date.now();
    }
    if (this.startedAt === undefined) return null;
    const elapsed = Date.now() - this.startedAt, landing = tileAhead(me.motion, now);
    const { ship, you, landed } = arrivalAt(elapsed, TOWN.berth, landing, OUTDOOR.height);
    if (ship === null || landed) {
      this.startedAt = undefined;
      this.arrival = null;
      this.sink();
      return null;
    }
    this.arrival = { ship, you, landed };
    this.ship!.visible = me.map === OUTDOOR.id;
    this.ship!.position.copy(worldOf(ship.at, SEA_LEVEL - DRAFT));
    return you && aboardAt(elapsed, you, landing);
  }

  // 船から降りるまで。この間は歩けない。
  get sailing(): boolean {
    return this.arrival !== null && !this.arrival.landed;
  }

  // 船が見えている間の、船の真ん中（3D の町の点）。
  get at(): Vector3 | null {
    return this.ship === undefined ? null : this.ship.position.clone();
  }

  private launch(): void {
    this.sink();
    this.ship = solidify(caravel(), this.materials);
    // 見本の船は舳先が南（+z）。海（南）から入り江の奥へ入ってくるので、北へ向ける。
    this.ship.rotation.y = Math.PI;
    this.scene.add(this.ship);
    this.moor(false);
  }

  private sink(): void {
    if (this.ship === undefined) return;
    this.scene.remove(this.ship);
    for (const part of this.ship.children) if (part instanceof Mesh) part.geometry.dispose();
    this.ship = undefined;
    this.moor(true);
  }
}
