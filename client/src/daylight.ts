import { DAYLIGHT } from "@nutmeg/shared";
import { Color, MathUtils, Vector3 } from "three";

// 3D の町の光を、長岡の太陽の高さから決める。朝・昼・夕・夜の 4 つ（design-tokens の DAYLIGHT）を、少しずつ混ぜる。
// 光を替えるのは client/src/town3d.ts の shine だけ。町・部屋・見晴らし台は、そこから渡された Light を塗る。

// 長岡の緯度と経度（度）。
const PLACE = { latitude: 37.45, longitude: 138.85 } as const;
// 光が替わり始めるときと、替わり終えるときの、太陽の高さ（度）。夜から朝（夕から夜）と、朝から昼（昼から夕）。
const DARK = [-6, -1] as const, BRIGHT = [3, 8] as const;
// 光を決め直す間隔。昼と夜の間は光が変わらないので、何も塗り直さない。
export const RELIGHT_MS = 20_000;

const TINTS = ["top", "mid", "low", "sunC", "keyC", "skyC", "gnd", "rimC"] as const;
const LEVELS = ["key", "hemi", "rim", "pane", "lamp", "near", "far"] as const;
// ある時刻の光。中身の意味は DAYLIGHT と同じ。色は線形の色空間で持ち、sun は長さ 1。
export type Light = Readonly<Record<(typeof TINTS)[number], Color> & Record<(typeof LEVELS)[number], number>> & {
  readonly sun: Vector3;
  readonly sea: readonly [deep: Color, pale: Color];
};

type Look = (typeof DAYLIGHT)[keyof typeof DAYLIGHT];
const lightOf = (look: Look): Light => ({
  ...look,
  ...Object.fromEntries(TINTS.map(name => [name, new Color(look[name])])) as Record<(typeof TINTS)[number], Color>,
  sun: new Vector3(...look.sun).normalize(),
  sea: [new Color(look.sea[0]), new Color(look.sea[1])],
});
export const MORNING = lightOf(DAYLIGHT.morning);
const DUSK = lightOf(DAYLIGHT.dusk), NIGHT = lightOf(DAYLIGHT.night);
// 昼の光。時刻が決まるまでと、時刻によらない絵に使う。
export const NOON = lightOf(DAYLIGHT.day);

// a から b へ、t（0〜1）だけ寄せた光。
function mix(a: Light, b: Light, t: number): Light {
  if (t === 0) return a;
  if (t === 1) return b;
  const blend = (from: Color, to: Color) => from.clone().lerp(to, t);
  // 太陽は、空の上の 2 点をいちばん短く結ぶ弧を、同じ速さで動かす。両端が地面より上なら、途中も上を通る。
  const apart = a.sun.angleTo(b.sun);
  return {
    ...Object.fromEntries(TINTS.map(name => [name, blend(a[name], b[name])])) as Record<(typeof TINTS)[number], Color>,
    ...Object.fromEntries(LEVELS.map(name => [name, MathUtils.lerp(a[name], b[name], t)])) as Record<(typeof LEVELS)[number], number>,
    sun: a.sun.clone().multiplyScalar(Math.sin((1 - t) * apart)).addScaledVector(b.sun, Math.sin(t * apart)).normalize(),
    sea: [blend(a.sea[0], b.sea[0]), blend(a.sea[1], b.sea[1])],
  };
}

// 長岡から見た太陽の高さ（度。大気で浮き上がる分は入れない）と、上っているところか。ms は 1970 年からのミリ秒。
// 米国海軍天文台の略算式。今の前後 200 年は、0.01 度ほどしかずれない。
export function sunAt(ms: number): { readonly height: number; readonly rising: boolean } {
  const { sin, cos, asin, atan2 } = Math, rad = MathUtils.DEG2RAD;
  // 2000 年 1 月 1 日の正午（世界時）からの日数。
  const days = ms / 86_400_000 - 10957.5;
  const anomaly = (357.529 + 0.98560028 * days) * rad;
  const along = (280.459 + 0.98564736 * days + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly)) * rad;
  const tilt = (23.439 - 0.00000036 * days) * rad;
  const ascension = atan2(cos(tilt) * sin(along), cos(along)), declination = asin(sin(tilt) * sin(along));
  // 真南から西へ、地球が回った角度。
  const turned = (280.46061837 + 360.98564736629 * days + PLACE.longitude) * rad - ascension, latitude = PLACE.latitude * rad;
  return {
    height: asin(sin(latitude) * sin(declination) + cos(latitude) * cos(declination) * cos(turned)) / rad,
    rising: sin(turned) < 0,
  };
}

// 時刻 ms の光。
export function daylight(ms: number): Light {
  const { height, rising } = sunAt(ms), low = rising ? MORNING : DUSK;
  return height < DARK[1]
    ? mix(NIGHT, low, MathUtils.smoothstep(height, ...DARK))
    : mix(low, NOON, MathUtils.smoothstep(height, ...BRIGHT));
}

// 遠くを溶かす霧の色。
export const hazeOf = ({ low, mid }: Light): Color => low.clone().lerp(mid, 0.45);

// 確かめるときに URL の ?at=2026-12-21T17:00（日本時間）で決めた時刻。なければ undefined。
export function askedTime(search: string): number | undefined {
  const at = Date.parse(`${new URLSearchParams(search).get("at")}+09:00`);
  return Number.isNaN(at) ? undefined : at;
}

// 今の光。毎フレーム turn を呼び、true が返ったときだけ塗り直す。
export class Daylight {
  light = NOON;
  private at = -Infinity;

  // fixed を渡すと、いつもその時刻の光にする。
  constructor(private readonly fixed?: number) {}

  // now は、サーバーに合わせた時刻。画面を隠していた間や、時計を合わせ直したときは、間隔より大きく動くので、すぐに決め直す。
  turn(now: number): boolean {
    if (Math.abs(now - this.at) < RELIGHT_MS) return false;
    this.at = now;
    const light = daylight(this.fixed ?? now);
    if (light === this.light) return false;
    this.light = light;
    return true;
  }
}
