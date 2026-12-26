import { expect, test } from "vitest";
import { MOVING, Pace, STILL } from "./pace";

// hz の画面で seconds 秒の間に、描いた更新の番号。更新の時刻は、1 ms ほど前後にゆれる。
function drawn(perSecond: number, hz: number, seconds = 10): number[] {
  const pace = new Pace();
  return Array.from({ length: hz * seconds }, (_, i) => i).filter(i => pace.due((i * 1000) / hz + Math.sin(i * 7.3), perSecond));
}
const gaps = (list: readonly number[]) => new Set(list.slice(1).map((i, k) => i - list[k]!));

test("上限がなければ、画面の更新のたびに描く", () => {
  for (const hz of [60, 90, 120]) expect(drawn(Infinity, hz)).toHaveLength(hz * 10);
});

test("上限を付けると、同じ間隔で間引く", () => {
  for (const [perSecond, hz, every] of [[60, 60, 1], [60, 120, 2], [30, 60, 2], [30, 120, 4], [20, 60, 3]] as const) {
    const list = drawn(perSecond, hz);
    expect(gaps(list), `${hz} Hz を ${perSecond} 回に`).toEqual(new Set([every]));
    expect(list).toHaveLength(perSecond * 10);
  }
});

test("画面を隠して戻ったあとは、すぐに描き、隠していた分をまとめて描かない", () => {
  const pace = new Pace();
  expect(pace.due(0, 30)).toBe(true);
  expect([60_000, 60_016.7, 60_033.3].map(time => pace.due(time, 30))).toEqual([true, false, true]);
  // 時刻が前に戻っても、止まらない。
  expect(pace.due(0, 30)).toBe(true);
});

test("上限を上げると、次の更新からすぐに描く", () => {
  const pace = new Pace();
  expect([pace.due(0, 30), pace.due(16.7, 30), pace.due(33.3, 30), pace.due(50, 72)]).toEqual([true, false, true, true]);
});

test("町で使う上限なら、よくある画面で 60 回に近く、止まっている間は 30 回に近い", () => {
  const rate = (perSecond: number, hz: number) => Math.round(drawn(perSecond, hz).length / 10);
  expect([60, 75, 90, 120, 144].map(hz => rate(MOVING, hz))).toEqual([60, 75, 90, 60, 72]);
  for (const hz of [60, 75, 90, 120, 144]) expect(gaps(drawn(MOVING, hz)).size, `${hz} Hz`).toBe(1);
  expect([60, 75, 120, 144].map(hz => rate(STILL, hz))).toEqual([30, 25, 30, 31]);
});
