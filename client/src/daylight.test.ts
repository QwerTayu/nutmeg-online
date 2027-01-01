import { Color, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { Daylight, type Light, NOON, RELIGHT_MS, askedTime, daylight, sunAt } from "./daylight";

const MINUTE = 60_000, jst = (at: string) => Date.parse(`${at}+09:00`);
// at から 1 分ずつ進めて、太陽の高さが初めて height を横切る時刻。
function crossing(at: number, height: number): number {
  const above = sunAt(at).height > height;
  let ms = at;
  while (sunAt(ms).height > height === above) ms += MINUTE;
  return ms;
}
const SOLSTICES = ["2026-03-20", "2026-06-21", "2026-09-23", "2026-12-22"];
// その日の、朝と夕の、夜から昼まで（昼から夜まで）の時刻。
const passages = SOLSTICES.flatMap(day => [`${day}T02:00`, `${day}T13:00`]).map(from => {
  const start = jst(from), morning = from.endsWith("02:00");
  return { from, marks: (morning ? [-6, -1, 3, 8] : [8, 3, -1, -6]).map(height => crossing(start, height)) };
});

// 国立天文台の新潟の値。太陽の上の縁が地平線に見えるとき（中心の高さが -50 分）を、日の出と日の入りとする。
test.each([
  ["春分", "2026-03-20", "05:48", "17:55"],
  ["夏至", "2026-06-21", "04:22", "19:09"],
  ["冬至", "2026-12-22", "06:56", "16:28"],
])("%s の日の出と日の入りが、5 分以内で合う", (_, day, rise, set) => {
  const error = (from: string, expected: string) => Math.abs(crossing(jst(`${day}T${from}`), -50 / 60) - jst(`${day}T${expected}`)) / MINUTE;
  expect(error("00:00", rise)).toBeLessThan(5);
  expect(error("12:00", set)).toBeLessThan(5);
});

test("昼・夜は決まった光のまま、日の出のころは朝、日の入りのころは夕になる", () => {
  const at = (time: string) => daylight(jst(`2026-12-22T${time}`));
  expect(at("12:00")).toBe(NOON);
  expect(at("09:00")).toBe(NOON);
  const [night, morning, dusk] = ["00:00", "07:05", "16:20"].map(at) as [Light, Light, Light];
  expect([at("22:00"), at("04:00")]).toEqual([night, night]);
  expect([morning, NOON, dusk, night].map(({ pane, lamp }) => [pane, lamp])).toEqual([[0.12, 0.25], [0, 0], [0.75, 0.8], [1.15, 1]]);
  expect(morning.sun.x).toBeGreaterThan(0);
  expect(dusk.sun.x).toBeLessThan(0);
});

test("1 つの光から次の光へは、15 分から 45 分かけて替わる", () => {
  for (const { from, marks: [a, b, c, d] } of passages) for (const minutes of [(b! - a!) / MINUTE, (d! - c!) / MINUTE]) {
    expect(minutes, from).toBeGreaterThan(15);
    expect(minutes, from).toBeLessThan(45);
  }
});

describe("少しずつ替わる", () => {
  const colors = ({ top, mid, low, sunC, keyC, skyC, gnd, rimC, sea }: Light) => [top, mid, low, sunC, keyC, skyC, gnd, rimC, ...sea];
  // 画面の色（0〜1）の差のうち、いちばん大きいもの。
  const tint = (a: Color, b: Color) => {
    const [p, q] = [a, b].map(each => each.clone().convertLinearToSRGB().toArray());
    return Math.max(...p!.map((v, i) => Math.abs(v - q![i]!)));
  };
  // step 進めたときの、いちばん大きい変化。levels は、その値が動く幅との割合。
  function widest(step: number) {
    const most = { color: 0, turn: 0, level: 0 };
    for (const { marks: [start, , , end] } of passages) for (let ms = start! - MINUTE; ms < end! + MINUTE; ms += MINUTE) {
      const a = daylight(ms), b = daylight(ms + step);
      colors(a).forEach((each, i) => { most.color = Math.max(most.color, tint(each, colors(b)[i]!)); });
      most.turn = Math.max(most.turn, (a.sun.angleTo(b.sun) * 180) / Math.PI);
      for (const [name, width] of [["key", 3.1], ["hemi", 1.75], ["rim", 0.55], ["pane", 1.15], ["lamp", 1], ["near", 700], ["far", 5200]] as const) {
        most.level = Math.max(most.level, Math.abs(a[name] - b[name]) / width);
      }
    }
    return most;
  }
  test("1 回の塗り直しで、色は 256 段のうち 6 段、太陽の向きは 2 度、強さは 2.5% より小さくしか動かない", () => {
    const { color, turn, level } = widest(RELIGHT_MS);
    expect(color * 255).toBeLessThan(6);
    expect(turn).toBeLessThan(2);
    expect(level).toBeLessThan(0.025);
  });
  test("1 分でも、色は 7%、太陽の向きは 6 度、強さは 7% より小さくしか動かない", () => {
    const { color, turn, level } = widest(MINUTE);
    expect(color).toBeLessThan(0.07);
    expect(turn).toBeLessThan(6);
    expect(level).toBeLessThan(0.07);
  });
  test("太陽は、いつも地面より上を通る", () => {
    for (const { marks: [start, , , end] } of passages) for (let ms = start!; ms < end!; ms += MINUTE) {
      const { sun } = daylight(ms);
      expect(sun.y).toBeGreaterThan(0.25);
      expect(sun.length()).toBeCloseTo(1);
    }
  });
});

test("混ぜても、もとの 4 つの光は変わらない", () => {
  const noon = NOON.mid.getHexString(), sun = NOON.sun.clone();
  for (const { marks: [start] } of passages) daylight(start! + 50 * MINUTE);
  expect(NOON.mid.getHexString()).toBe(noon);
  expect(NOON.sun).toEqual(sun);
  expect(NOON.sun).toBeInstanceOf(Vector3);
});

describe("Daylight", () => {
  const sunset = jst("2026-12-22T16:45");
  test("間隔ごとに決め直し、長く隠していて戻ったときと、時計を合わせ直したときは、すぐに決め直す", () => {
    const sky = new Daylight();
    expect(sky.turn(sunset)).toBe(true);
    expect(sky.turn(sunset + RELIGHT_MS - 1)).toBe(false);
    expect(sky.turn(sunset + RELIGHT_MS)).toBe(true);
    expect(sky.turn(jst("2026-12-22T23:00"))).toBe(true);
    expect(sky.light.lamp).toBe(1);
    expect(sky.turn(sunset)).toBe(true);
    expect(sky.light).toEqual(daylight(sunset));
  });
  test("昼の間と夜の間は、塗り直さない", () => {
    const sky = new Daylight();
    expect(sky.turn(jst("2026-12-22T10:00"))).toBe(false);
    expect(sky.turn(jst("2026-12-22T14:00"))).toBe(false);
    expect(sky.turn(jst("2026-12-22T20:00"))).toBe(true);
    expect(sky.turn(jst("2026-12-22T23:00"))).toBe(false);
  });
  test("URL で決めた時刻の光にする。時計が進んでも変わらない", () => {
    const sky = new Daylight(askedTime("?at=2026-12-21T22:00"));
    sky.turn(jst("2026-06-21T12:00"));
    expect(sky.light.lamp).toBe(1);
    expect(askedTime("?at=2026-12-21T17:00")).toBe(Date.UTC(2026, 11, 21, 8));
    expect(["", "?at=", "?at=夜"].map(askedTime)).toEqual([undefined, undefined, undefined]);
  });
});
