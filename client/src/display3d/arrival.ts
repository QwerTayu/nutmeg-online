import { type MemberId, OUTBOUND_MS, OUTDOOR, type Placed, SAIL_MS, STEP_MS, TOWN, type Tile, tileAhead } from "@nutmeg/shared";
import type { Vector3 } from "three";
import type { TownConnection } from "../connection";
import type { Aboard, Riders } from "../people3d/people";
import { sailingAt } from "../ship";
import type { TownWorld } from "../town3d-world/world";
import { worldOf } from "../view3d";

// 初めて町に来た人を、港の船が迎えに出て、乗せて帰ってくるところ。船と人がいつどこにいるかは client/src/ship.ts の sailingAt が、
// どの航海を見せるかは client/src/voyage.ts の Harbor が決める。ここでは、町の船（client/src/town3d-world/）を動かし、人を甲板に立たせて、船着場に降ろす。
// 毎フレーム、時刻から決め直すので、建物の中にいた間やタブが裏に回っていた間に進んだ分も、見えたときには今の場所になる。

// 甲板の上で立つところ。船の真ん中から、東へ x、南へ z ボクセル。帆柱と帆・船室・荷に重ならないところを、乗った順に、離れたところから使う。数は SHIP_SEATS と同じ。
export const STANDS: readonly { readonly x: number; readonly z: number }[] = [{ x: 10, z: -15 }, { x: 10, z: 17 }, { x: 0, z: -46 }, { x: 10, z: 1 }];
// 船着場へ降りるときに、跳び上がる高さ。
const HOP = 6;

// 甲板の deck に立っている人が、landing のマスへ ashore（0〜1）だけ降りたときの足元。
export function steppingAt(ashore: number, deck: Vector3, landing: Tile): Aboard {
  const pier = worldOf(landing), feet = deck.clone().lerp(pier, ashore);
  feet.y += HOP * 4 * ashore * (1 - ashore);
  return { feet, heading: ashore === 0 ? undefined : Math.atan2(pier.x - deck.x, pier.z - deck.z) };
}

// 自分を乗せた船。
type Trip = {
  // 沖から戻り始める時刻。
  readonly back: number;
  // 自分が乗った航海の、出た時刻。ほかの人の画面に見えない、自分だけの船旅なら undefined。
  readonly sailedAt: number | undefined;
  readonly seat: number;
};

export class ShipArrival {
  private trip: Trip | undefined;
  // 自分の船旅が終わった時刻（気づいたフレームの時刻ではない。その間に次の船が出ることがある）。それより前に出た船は、もう泊まっていることにする。
  private landedAt = -Infinity;

  constructor(private readonly town: TownConnection, private readonly ship: Pick<TownWorld, "sail" | "onDeck">) {}

  // 毎フレーム、人を動かす前に呼ぶ。open は、船の画面（client/loading/）が開いて、町が見えているか。開くまでは、自分を乗せた船を沖で待たせる。
  sail(me: Placed | undefined, now: number, open: boolean): Riders {
    const { town, ship } = this, { you } = town;
    const riders = new Map<MemberId, Aboard | null>();
    if (me === undefined || you === null) return riders;
    if (town.takeArrivalByShip()) now = this.embark(you);
    if (!open && this.trip !== undefined && now > this.trip.back) this.depart({ ...this.trip, back: now });

    if (this.trip !== undefined && now >= this.trip.back + SAIL_MS + STEP_MS) {
      this.landedAt = this.trip.back + SAIL_MS + STEP_MS;
      this.trip = undefined;
    }
    const { trip } = this, latest = town.harbor.voyage;
    const voyage = latest !== null && (trip === undefined ? latest.sailedAt >= this.landedAt : latest.sailedAt === trip.sailedAt) ? latest : null;
    const sailedAt = trip === undefined ? voyage?.sailedAt : trip.back - OUTBOUND_MS;
    const sailing = sailedAt === undefined ? null : sailingAt(now - sailedAt, TOWN.berth, OUTDOOR.height, trip !== undefined);
    ship.sail(sailing?.ship ?? null);
    if (sailing === null) return riders;
    const board = (id: MemberId, seat: number, landing: Tile) => {
      const { x, z } = STANDS[seat % STANDS.length]!;
      riders.set(id, steppingAt(sailing.ashore, ship.onDeck(x, z), landing));
    };
    voyage?.riders.forEach((id, seat) => {
      const presence = town.members.get(id);
      if (presence === undefined || !town.harbor.aboard(presence)) return;
      if (sailing.outbound && trip === undefined) riders.set(id, null);
      else board(id, seat, tileAhead(presence.motion, now));
    });
    if (trip !== undefined) board(you, trip.seat, tileAhead(me.motion, now));
    return riders;
  }

  // 自分が船で着く途中か。降りるまでは歩けない。
  get sailing(): boolean {
    return this.trip !== undefined;
  }

  // 自分が船で着いた。町を描き始めるのが、船が沖から戻り始めるのに間に合わなければ、描き始めてから戻る（着くところを見逃さない）。
  // 時刻は、船の形を作ったあとに読み直して返す。
  private embark(you: MemberId): number {
    const { town, ship } = this, { voyage } = town.harbor, seat = voyage?.riders.indexOf(you) ?? -1;
    ship.sail(sailingAt(0, TOWN.berth, OUTDOOR.height, true)!.ship);
    const now = town.serverNow();
    this.depart(voyage === null || seat < 0
      ? { back: now, sailedAt: undefined, seat: 0 }
      : { back: Math.max(now, voyage.sailedAt + OUTBOUND_MS), sailedAt: voyage.sailedAt, seat });
    return now;
  }

  private depart(trip: Trip): void {
    this.trip = trip;
    this.town.harbor.mooredAt = trip.back + SAIL_MS;
  }
}
