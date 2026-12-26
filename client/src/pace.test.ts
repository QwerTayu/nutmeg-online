import { expect, test } from "vitest";
import { Pace } from "./pace";

// hz の画面で seconds 秒の間に、描いた更新の番号。更新の時刻は、1 ms ほど前後にゆれる。
function drawn(perSecond: number, hz: number, seconds = 10): number[] {
  const pace = new Pace(perSecond);
  return Array.from({ length: hz * seconds }, (_, i) => i).filter(i => pace.due((i * 1000) / hz + Math.sin(i * 7.3)));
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
  const pace = new Pace(30);
  expect(pace.due(0)).toBe(true);
  expect([60_000, 60_016.7, 60_033.3].map(time => pace.due(time))).toEqual([true, false, true]);
  // 時刻が前に戻っても、止まらない。
  expect(pace.due(0)).toBe(true);
});
