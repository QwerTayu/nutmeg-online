import { type MemberId, MOORED_MS, OUTBOUND_MS, OUTDOOR, type Point, type Presence, SAIL_MS, SHIP_SEATS, STEP_MS, TOWN, VOYAGE_MS, type Voyage } from "@nutmeg/shared";
import { Vector3 } from "three";
import { expect, test } from "vitest";
import type { TownConnection } from "../connection";
import { VOXELS, worldOf } from "../view3d";
import { Harbor } from "../voyage";
import { STANDS, ShipArrival, steppingAt } from "./arrival";

const [me, ann, ben] = ["1", "2", "3"] as [MemberId, MemberId, MemberId];
const pier = { x: 12, y: 36 };
const standing = (memberId: MemberId, startedAt = 0, tile = pier): Presence => ({ memberId, name: memberId, map: OUTDOOR.id, motion: { path: [tile], startedAt, speed: 4 } });

// 画面 1 つ。時刻 now のフレームを描くと、船の場所（泊まっていれば null）と、船で着く途中の人を返す。open は、船の画面が開いて、町が見えているか。
function screen(you: MemberId, { byShip = false, voyage, enteredAt = 0 }: { byShip?: boolean; voyage?: Voyage; enteredAt?: number } = {}) {
  const harbor = new Harbor(), members = new Map([[you, standing(you, enteredAt)]]), clock = { now: enteredAt };
  harbor.enter(voyage, enteredAt);
  const town = {
    you, members, harbor,
    serverNow: () => clock.now,
    takeArrivalByShip: () => byShip && !(byShip = false),
  } as unknown as TownConnection;
  const ship: { at: Point | null } = { at: null };
  const arrival = new ShipArrival(town, {
    sail: at => { ship.at = at; },
    onDeck: (x, z) => worldOf(ship.at ?? { x: 0, y: 0 }, 2).add(new Vector3(x, 0, z)),
  });
  const frame = (now: number, open = true) => {
    clock.now = now;
    const riders = arrival.sail(members.get(you), now, open);
    return { ship: ship.at, riders, sailing: arrival.sailing };
  };
  // ほかの人が船に乗ってきた。
  const joins = (memberId: MemberId, voyage: Voyage) => {
    members.set(memberId, standing(memberId, voyage.sailedAt));
    harbor.join(voyage);
  };
  const walks = (memberId: MemberId, now: number) => {
    members.set(memberId, { ...standing(memberId), motion: { path: [pier, { x: 14, y: 36 }], startedAt: now, speed: 4 } });
  };
  return { frame, joins, walks, members, harbor };
}

test("甲板の立つところは、乗れる人数だけある", () => {
  expect(STANDS).toHaveLength(SHIP_SEATS);
  expect(new Set(STANDS.map(({ x, z }) => `${x},${z}`)).size).toBe(SHIP_SEATS);
});

test("甲板から、進む向きを向いて跳び降り、降りるマスの地面にちょうど着く", () => {
  const deck = worldOf({ x: 8.5, y: 36 }, 2);
  expect(steppingAt(0, deck, pier)).toEqual({ feet: deck, heading: undefined });
  expect(steppingAt(0.01, deck, pier).feet.distanceTo(deck)).toBeLessThan(2);
  expect(Math.sin(steppingAt(0.2, deck, pier).heading!)).toBeGreaterThan(0.9);
  expect(steppingAt(0.5, deck, pier).feet.y).toBeGreaterThan(deck.y);
  expect(steppingAt(0.99, deck, pier).feet.distanceTo(worldOf(pier))).toBeLessThan(2);
});

test("見ている人の画面では、港の船が沖へ出て、新しい人を甲板に乗せて戻り、降ろして泊まる", () => {
  const { frame, joins } = screen(me);
  expect(frame(900)).toEqual({ ship: null, riders: new Map(), sailing: false });
  joins(ann, { sailedAt: 1000, riders: [ann] });
  const out = frame(1000 + OUTBOUND_MS / 2), back = frame(1000 + OUTBOUND_MS + SAIL_MS / 2), stepping = frame(1000 + MOORED_MS + STEP_MS / 2);
  expect(out.ship!.y).toBeGreaterThan(TOWN.berth.y + TOWN.berth.height);
  expect(out.riders).toEqual(new Map([[ann, null]]));
  // 甲板の上にいて、船と一緒に進む。
  expect(back.riders.get(ann)!.feet.z).toBeCloseTo(worldOf(back.ship!).z + STANDS[0]!.z);
  expect(back.riders.get(ann)!.heading).toBeUndefined();
  expect(stepping.riders.get(ann)!.feet.x).toBeGreaterThan(back.riders.get(ann)!.feet.x);
  expect(stepping.riders.get(ann)!.heading).toBeDefined();
  expect(frame(1000 + VOYAGE_MS)).toEqual({ ship: null, riders: new Map(), sailing: false });
  // 見ている人は、その間も歩ける。
  expect([out, back, stepping].some(({ sailing }) => sailing)).toBe(false);
});

test("本人の画面は沖から始まり、降りる時刻は、ほかの人の画面とそろう", () => {
  const voyage = { sailedAt: 1000, riders: [me] }, mine = screen(me, { byShip: true, voyage, enteredAt: 1001 });
  const first = mine.frame(1400);
  expect(first.ship!.y).toBeGreaterThan(OUTDOOR.height);
  expect(first.riders.get(me)!.feet.z).toBeGreaterThan(OUTDOOR.height * VOXELS);
  const other = screen(ben);
  other.joins(me, voyage);
  for (const at of [OUTBOUND_MS, OUTBOUND_MS + 700, MOORED_MS + 100]) {
    const [a, b] = [mine, other].map(({ frame }) => frame(1000 + at));
    expect(a!.ship).toEqual(b!.ship);
    expect(a!.riders).toEqual(b!.riders);
  }
  expect(mine.frame(1000 + VOYAGE_MS - 1).sailing).toBe(true);
  expect(mine.frame(1000 + VOYAGE_MS)).toEqual({ ship: null, riders: new Map(), sailing: false });
});

test("続けて来た人は、どの画面でも同じ船の、別のところに立つ", () => {
  const both = { sailedAt: 1000, riders: [ann, ben] }, at = 1000 + OUTBOUND_MS + 500;
  const annSees = screen(ann, { byShip: true, voyage: { sailedAt: 1000, riders: [ann] }, enteredAt: 1000 });
  annSees.frame(1100);
  annSees.joins(ben, both);
  const benSees = screen(ben, { byShip: true, voyage: both, enteredAt: 1800 });
  benSees.members.set(ann, standing(ann, 1000));
  const iSee = screen(me);
  iSee.joins(ann, { sailedAt: 1000, riders: [ann] });
  iSee.joins(ben, both);
  // 乗っている 2 人の画面では、沖で待つ間から、2 人とも甲板にいる。
  expect(annSees.frame(1900).riders.get(ben)).not.toBeNull();
  expect(benSees.frame(1900).riders.get(ann)).not.toBeNull();
  const seen = [annSees, benSees, iSee].map(({ frame }) => Object.fromEntries(frame(at).riders));
  expect(seen[1]).toEqual(seen[0]);
  expect(seen[2]).toEqual(seen[0]);
  expect(seen[0]![ann]!.feet.distanceTo(seen[0]![ben]!.feet)).toBeGreaterThan(10);
});

test("船が戻り始めてから来た人は、自分の画面でだけ、短い船旅をする", () => {
  // ann の船が戻っている間に、ben が来た。
  const late = screen(ben, { byShip: true, enteredAt: 4000 });
  late.members.set(ann, standing(ann, 1000));
  const first = late.frame(4200);
  expect(first.ship!.y).toBeGreaterThan(OUTDOOR.height);
  expect([...first.riders.keys()]).toEqual([ben]);
  // 自分の船旅の間に出た次の船は、見せない。
  late.joins(me, { sailedAt: 6000, riders: [me] });
  expect([...late.frame(6500).riders.keys()]).toEqual([ben]);
  expect(late.frame(4200 + SAIL_MS + STEP_MS - 1).sailing).toBe(true);
  expect(late.frame(4200 + SAIL_MS + STEP_MS)).toEqual({ ship: null, riders: new Map(), sailing: false });
  expect(late.frame(7500)).toEqual({ ship: null, riders: new Map(), sailing: false });
  // 見せない船の人は、着いたとも知らせない。
  const arrived = (now: number) => late.harbor.takeArrived(now, late.members, ben);
  expect(arrived(6000 + MOORED_MS)).toEqual([]);
  // そのあとの船は、見せる。
  late.joins(me, { sailedAt: 12_000, riders: [me] });
  expect(late.frame(13_000).ship).not.toBeNull();
  expect(arrived(12_000 + MOORED_MS)).toEqual([me]);
});

test("町を描き始めるのが遅れても、船が港に入ってくるところから見せる", () => {
  const { frame } = screen(me, { byShip: true, voyage: { sailedAt: 1000, riders: [me] }, enteredAt: 1000 });
  expect(frame(8000).ship!.y).toBeGreaterThan(OUTDOOR.height);
  expect(frame(8000 + SAIL_MS + STEP_MS - 1).sailing).toBe(true);
  expect(frame(8000 + SAIL_MS + STEP_MS)).toEqual({ ship: null, riders: new Map(), sailing: false });
});

test("船の画面が開くまでは、自分を乗せた船を沖で待たせ、開いてから港に入る", () => {
  const { frame, harbor } = screen(me, { byShip: true, voyage: { sailedAt: 1000, riders: [me] }, enteredAt: 1000 });
  const offshore = frame(1000 + OUTBOUND_MS, false).ship!;
  // 開く前なら、着くはずの時刻を過ぎても、沖にいる。
  for (const now of [1000 + VOYAGE_MS, 19_000]) expect(frame(now, false)).toMatchObject({ ship: offshore, sailing: true });
  expect(harbor.landedAt).toBe(19_000 + SAIL_MS + STEP_MS);
  expect(frame(19_100).ship!.y).toBeLessThan(offshore.y);
  expect(frame(19_000 + SAIL_MS + STEP_MS - 1).sailing).toBe(true);
  expect(frame(19_000 + SAIL_MS + STEP_MS)).toEqual({ ship: null, riders: new Map(), sailing: false });
});

test("船が沖に着く前に船の画面が開いたら、降りる時刻は、ほかの人の画面とそろう", () => {
  const { frame } = screen(me, { byShip: true, voyage: { sailedAt: 1000, riders: [me] }, enteredAt: 1000 });
  frame(1000 + OUTBOUND_MS - 100, false);
  expect(frame(1000 + VOYAGE_MS - 1).sailing).toBe(true);
  expect(frame(1000 + VOYAGE_MS).sailing).toBe(false);
});

test("船の画面が開くのを待っている間も、ほかの人の船旅は進む", () => {
  const { frame, joins } = screen(me), at = 1000 + OUTBOUND_MS + 500;
  joins(ann, { sailedAt: 1000, riders: [ann] });
  const waiting = frame(at, false);
  expect(waiting.riders.get(ann)).not.toBeNull();
  expect(frame(at)).toEqual(waiting);
});

test("乗っているはずの人が歩き始めたら本当の場所に出し、町を出たら消す。船はそのまま港に戻る", () => {
  const { frame, joins, walks, members } = screen(me), back = 1000 + OUTBOUND_MS + 1000;
  joins(ann, { sailedAt: 1000, riders: [ann] });
  joins(ben, { sailedAt: 1000, riders: [ann, ben] });
  const before = frame(back).riders.get(ben);
  walks(ann, back);
  // 前に乗った人が降りても、残った人の立つところは変わらない。
  expect(frame(back).riders).toEqual(new Map([[ben, before]]));
  members.delete(ben);
  expect(frame(back).riders).toEqual(new Map());
  expect(frame(back).ship).not.toBeNull();
  expect(frame(1000 + VOYAGE_MS).ship).toBeNull();
});

test("つなぎ直すと船は泊まっていて、途中の船に次の人が乗っても動かさない", () => {
  const { frame, joins, harbor, members } = screen(me);
  joins(ann, { sailedAt: 1000, riders: [ann] });
  expect(frame(2000).ship).not.toBeNull();
  harbor.enter(undefined, 2100);
  expect(frame(2200)).toEqual({ ship: null, riders: new Map(), sailing: false });
  members.set(ben, standing(ben, 2300));
  harbor.join({ sailedAt: 1000, riders: [ann, ben] });
  expect(frame(2400)).toEqual({ ship: null, riders: new Map(), sailing: false });
});

test("タブが裏に回っている間に航海が終わっていたら、船は泊まっている", () => {
  const { frame, joins } = screen(me);
  joins(ann, { sailedAt: 1000, riders: [ann] });
  expect(frame(1500).ship).not.toBeNull();
  expect(frame(60_000)).toEqual({ ship: null, riders: new Map(), sailing: false });
});

test.each([["降りた次のフレームまでの間", 1000 + VOYAGE_MS], ["タブが裏に回っている間", 8000]])("自分が降りたあと、%sに出た次の船も、動いて見える", (_, sailedAt) => {
  const mine = screen(me, { byShip: true, voyage: { sailedAt: 1000, riders: [me] }, enteredAt: 1000 });
  mine.frame(1500);
  mine.joins(ann, { sailedAt, riders: [ann] });
  const first = mine.frame(sailedAt + 12);
  expect(first.sailing).toBe(false);
  expect(first.ship).not.toBeNull();
  expect(mine.frame(sailedAt + OUTBOUND_MS + 1000).riders.get(ann)).toBeTruthy();
});

test("描き始めるのが遅れて船が遅く着く画面では、一緒に乗った人の知らせも、船が着いてから出す", () => {
  const both = { sailedAt: 1000, riders: [ann, me] }, mine = screen(me, { byShip: true, voyage: both, enteredAt: 1900 });
  mine.members.set(ann, standing(ann, 1000));
  mine.frame(3500);
  const arrived = (now: number) => mine.harbor.takeArrived(now, mine.members, me);
  expect(arrived(1000 + MOORED_MS)).toEqual([]);
  expect(arrived(3500 + SAIL_MS - 1)).toEqual([]);
  expect(arrived(3500 + SAIL_MS)).toEqual([ann]);
});

test("船が沖へ出ている間につなぎ直した人は、もう船着場にいるので、船に乗せない", () => {
  const { frame, joins, harbor, members } = screen(me);
  joins(ann, { sailedAt: 1000, riders: [ann] });
  joins(ben, { sailedAt: 1000, riders: [ann, ben] });
  members.set(ann, standing(ann, 1500));
  harbor.rejoin(ann);
  expect([...frame(1600).riders.keys()]).toEqual([ben]);
  expect([...frame(1000 + OUTBOUND_MS + 500).riders.keys()]).toEqual([ben]);
  // 次の航海には、持ち越さない。
  joins(ann, { sailedAt: 20_000, riders: [ann] });
  expect([...frame(20_500).riders.keys()]).toEqual([ann]);
});
