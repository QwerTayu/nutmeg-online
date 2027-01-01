import { belfryLevel, WORLD_SCALE } from "@nutmeg/shared";
import { Grid } from "../voxel/grid";
import { lime, mod, type Skin } from "../voxel/kit";
import { disc, plank, roomDoor, rug } from "./furniture";
import { doorway, floor, front, lampOn, loose, put, seenFromAbove, wall, wood, type RoomPlan } from "./rooms";

const T = WORLD_SCALE.voxelsPerTile, width = 9 * T, height = 120;

// 歯先と輪、6 本の腕。奥の梁から軸を出す。
function gear(r: number): Grid {
  const g = new Grid(-r, -r, -8, r, r, 6);
  for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) {
    const a = Math.atan2(y, x), d = Math.hypot(x, y);
    if (d > r - (Math.cos(a * (r - 2)) > 0 ? 0 : 3)) continue;
    if (d < 5) g.box(x, y, -8, x, y, 6, d < 3 ? "gold:2" : "steel:1");
    else if (d >= r - 6 || Math.abs(Math.sin(a * 3)) * d < 4)
      g.box(x, y, 0, x, y, 4, (_, b, z) => z < 4 ? "bronze:1" : b > 0 ? "gold:2" : "bronze:2");
  }
  return g;
}

// 綱と時計の仕掛けは、階段から見て手前に来たときだけ透かす。
function clockwork() {
  const part = loose([
    ...[76, 170].map(z => ({ from: [65, z] as const, to: [190, z] as const, height })),
    ...[65, 190].map(x => ({ from: [x, 76] as const, to: [x, 170] as const, height })),
  ]);
  const frame = new Grid(0, 0, 0, 120, height - 12, 90);
  for (const x of [5, 104]) {
    frame.box(x, 0, 8, x + 8, height - 12, 16, "timber:1.5");
    for (const y of [12, 66, 102]) frame.box(x - 1, y, 7, x + 9, y + 4, 17, "steel:1");
  }
  for (const y of [29, 47, 100]) frame.box(1, y, 9, 117, y + 7, 16, "timber:2");
  put(part, gear(26), 114, 62, 102);
  put(part, gear(18), 151, 44, 102);
  for (const [x, bottom] of [[76, 21], [98, 39]] as const) {
    disc(frame, x, 43, 2, bottom, height - 12, "steel:1");
    disc(frame, x, 43, 8, bottom, bottom + 24, (_, y) => mod(y - bottom, 12) < 2 ? "gold:2" : "bronze:1.5");
  }
  // 足元で輪に巻いた鐘の綱。
  disc(frame, 38, 72, 3, 0, height - 12, (x, y) => mod(x + y, 6) < 2 ? "rope:1" : "rope:2.5");
  for (let r = 6; r <= 18; r += 4) disc(frame, 38, 72, r, 0, 4,
    (x, y, z) => Math.hypot(x - 38, z - 72) < r - 3 ? null : y === 4 ? "rope:2" : "rope:1");
  put(part, frame, 68, 12, 79);
  return part;
}

export function belfry(): RoomPlan {
  const skin: Skin = (u, y) => y > height - 7 ? "timber:1.5" : lime(u, y, 4, 2).replace("lime", "stone");
  const n = wall("N", 0, T, width, skin, { height, windows: [[48, 66, 20, 38], [124, 79, 20, 30]] });
  const w = wall("W", 0, 10 * T, width, skin, { height, windows: [[56, 32, 20, 45], [142, 51, 20, 45]] });
  const e = wall("E", width, T, width, skin, { height, windows: [[102, 48, 20, 44], [166, 36, 20, 44]] });
  const s = front(width, 10 * T, width, 4.5 * T, skin, [], height);
  const top = belfryLevel(8, 1);
  put(n, roomDoor(), Math.floor(8.5 * T), top, 1);
  lampOn(n, 171, top + 35);
  lampOn(w, 98, 55);
  lampOn(s, 126, 29);
  const room = floor([{ x: 0, y: 1, width: 9, depth: 9 }], wood);
  doorway(room, 4.5, 10);
  put(room, rug(15, 9, "red"), 8.5 * T, top, 1.5 * T);

  // 階段の下を板でふさぎ、内側の縁に手すりを渡す。
  for (let i = 0; i < 2; i++) {
    const north = i === 0, length = (north ? 5 : 9) * T;
    const g = new Grid(0, -1, 0, north ? 2 * T - 1 : length - 1, top + 20, north ? length - 1 : 2 * T - 1);
    for (let u = 0; u < length; u++) {
      const step = Math.floor(u / T), h = north ? belfryLevel(0, step + 3) : belfryLevel(step, 1);
      const box = (a: number, b: number, low: number, high: number, color: string) =>
        north ? g.box(a, low, u, b, high, u, color) : g.box(u, low, a, u, high, b, color);
      // 両側と段の境だけに板を立てる。
      if (mod(u, T) === 0 || u === length - 1) box(0, 2 * T - 1, -1, h - 2, "timber:0.5");
      else for (const edge of [0, 2 * T - 1]) box(edge, edge, -1, h - 2, "timber:1");
      for (let v = 0; v < 2 * T; v++) box(v, v, h - 1, h - 1, mod(u, T) === 0 ? "timber:3" : plank(v, u));
      if (!north && step < 2) continue;
      if (mod(u, T) < 4) box(2 * T - 4, 2 * T - 1, h, h + 19, "timber:1");
      box(2 * T - 4, 2 * T - 1, h + 14, h + 17, "timber:2");
      box(2 * T - 4, 2 * T - 1, h + 18, h + 18, "gold:1.5");
    }
    put(room, g, 0, 0, north ? 3 * T : T);
  }
  const base = new Grid(0, 0, 0, 7 * T - 1, 11, 7 * T - 1);
  for (let z = 0; z < 7 * T; z++) base.box(z < 5 * T ? 0 : 3 * T, 0, z, 7 * T - 1, 11, z,
    (x, y) => y === 11 ? lime(x, z, 2, 1.5) : "stone:1");
  put(room, base, 2 * T, 0, 3 * T);
  return { parts: seenFromAbove([room, n, e, w, s, clockwork()]), glows: [
    { at: [38, 65, 151], power: 0.9 },
    // 点の光はそのまま。帽子も収まるよう、ランタンだけ階段の二段下に吊るす。
    { at: [150, 98, 50], power: 0.9, hanger: [150 - 2 * T, 50] },
    { at: [155, 66, 180], power: 0.8 },
  ] };
}
