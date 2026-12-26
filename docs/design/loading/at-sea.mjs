// 沖の船を見る向き。船（ship.mjs）と、まわりの水（wake.mjs）で同じにする。
import { LIGHT, T, World } from "./trace.mjs";

// 右の後ろの、少し上から見る。船は、港へ向かって奥へ進む。
const YAW = 1, DOWN = 0.29, HARBOUR = Math.PI - 0.35;
// 見る先の高さ（船の底から）と、船の水に浮かぶ高さ。
const MIDDLE = 74;
export const WATERLINE = 9;

export const FORWARD = [Math.sin(YAW), 0, Math.cos(YAW)], RIGHT = [-Math.cos(YAW), 0, Math.sin(YAW)];
export const TO = [Math.sin(YAW) * Math.cos(DOWN), -Math.sin(DOWN), Math.cos(YAW) * Math.cos(DOWN)];
const UP = [RIGHT[1] * TO[2] - RIGHT[2] * TO[1], RIGHT[2] * TO[0] - RIGHT[0] * TO[2], RIGHT[0] * TO[1] - RIGHT[1] * TO[0]];
// 絵の真ん中から、右へ u・上へ v ボクセルの点を通る光線の、出どころ。
export const from = (u, v) => [0, MIDDLE, 0].map((c, k) => c + RIGHT[k] * u + UP[k] * v - TO[k] * 600);

// 港の絵と同じ向きから光が当たるように、光の向きを船に合わせて回す。
const turned = ([x, y, z]) => {
  const c = Math.cos(YAW - HARBOUR), n = Math.sin(YAW - HARBOUR);
  return [x * c + z * n, y, -x * n + z * c];
};
export const light = { ...LIGHT, sun: turned(LIGHT.sun), rim: turned(LIGHT.rim) };
export const ship = new World().add(T.GRIDS.caravel(), [0, 0, 0]).build();
