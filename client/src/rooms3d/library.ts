import { WORLD_SCALE } from "@nutmeg/shared";
import { type Cull, type Placement, Grid, hash } from "../voxel/grid";
import { mod, planks, plaster, type Skin } from "../voxel/kit";
import * as F from "./furniture";
import { doorway, floor, front, lampOn, loose, put, wall, wood, type RoomPlan } from "./rooms";

// 見本（PR #11 の halls.js と fittings.js）を写したもの。
const omitBottom: Cull = (_x, _z, _nx, ny) => ny < 0;
const T = WORLD_SCALE.voxelsPerTile;

function ladder(h: number): Grid {
  const g = new Grid(-7, 0, 0, 7, h, 18);
  for (let y = 0; y < h; y++) {
    const z = Math.round((1 - y / h) * 14);
    for (const x of [-6, 4]) g.box(x, y, z, x + 1, y, z + 1, "timber:2.25");
    if (mod(y, 7) === 4) g.box(-4, y, z, 3, y, z + 1, "timber:1.5");
  }
  return g;
}

function lectern(): Grid {
  const g = new Grid(-10, 0, -9, 10, 34, 9);
  g.box(-7, 0, -5, 6, 2, 5, "timber:1").box(-2, 3, -2, 1, 20, 1, "timber:1.5");
  for (let z = -7; z < 8; z++) g.box(-9, 26 - ((z + 7) >> 1), z, 8, 27 - ((z + 7) >> 1), z, (x, y) => (z === 7 ? "gold:1.75" : `timber:${y & 1 ? 2 : 1.25}`));
  for (let z = -5; z < 5; z++) g.box(-7, 28 - ((z + 7) >> 1), z, 6, 28 - ((z + 7) >> 1), z, x => (x === -1 || x === 0 ? "rope:1.5" : mod(z, 2) && Math.abs(x + 0.5) < 5.5 ? "rope:1.75" : "cream:3"));
  return g;
}

function globe(r: number): Grid {
  const g = new Grid(-r - 5, 0, -r - 5, r + 5, r * 2 + 26, r + 5), cy = 14 + r;
  F.disc(g, 0, 0, r * 0.8, 0, 1, "timber:1");
  F.disc(g, 0, 0, 2, 2, 13, "timber:1.75");
  for (let dy = -r; dy < r; dy++) F.disc(g, 0, 0, Math.sqrt(r * r - (dy + 0.5) ** 2), cy + dy, cy + dy, (x, y, z) => {
    const a = Math.atan2(z + 0.5, x + 0.5);
    return hash(Math.floor(a * 2.2 + (y >> 2)), y >> 2, 6) > 0.62 ? "rope:2" : mod(y - cy, 5) === 0 ? "sea:1.6" : "sea:2.2";
  });
  for (let i = 0; i < 80; i++) {
    const a = (i / 80) * Math.PI * 2;
    g.set(Math.round(Math.cos(a) * (r + 2)), cy + Math.round(Math.sin(a) * (r + 2)), 0, "gold:2");
  }
  return g;
}

function longTable(seed: number): Grid {
  const w = 44, d = 13, lamps = 2;
  const g = new Grid(-w - 1, 0, -d - 1, w + 1, 34, d + 1);
  for (const x of [-w + 3, w - 6]) for (const z of [-d + 2, d - 5]) g.box(x, 0, z, x + 2, 13, z + 2, "timber:1");
  g.box(-w, 14, -d, w - 1, 16, d - 1, (x, y, z) => (y === 16 ? F.plank(x + 80, z, 2.25, seed) : "timber:1.25"));
  for (let i = 0; i < lamps; i++) {
    const x = Math.round(-w + (2 * w * (i + 0.5)) / lamps);
    g.box(x - 2, 17, -2, x + 1, 17, 1, "gold:1.25").box(x - 1, 18, -1, x, 23, 0, "gold:2").box(x - 4, 24, -3, x + 3, 28, 2, (a, y) => (y === 28 ? "gold:1.5" : `green:${y === 24 ? 3 : 2.25}`)).box(x - 3, 23, -2, x + 2, 23, 1, "glow:2");
  }
  return g;
}

function veiled(w: number, rows: number, seed: number): Grid {
  const g = new Grid(-1, 0, 0, w + 1, rows * 17 + 10, 11), n = Math.round(w / 18), bw = (w - 2) / n;
  g.box(0, 0, 0, w - 1, rows * 17 + 2, 0, "timber:0.75").box(-1, rows * 17 + 2, 0, w, rows * 17 + 5, 9, (_, y) => (y > rows * 17 + 4 ? "timber:2.5" : "timber:1.5"));
  for (let r = 0; r <= rows; r++) g.box(0, r * 17, 0, w - 1, r * 17 + 1, 8, (_, y, z) => (z === 8 ? "timber:2.25" : "timber:1.25"));
  for (let i = 0; i <= n; i++) {
    const x = Math.round(i * bw);
    g.box(x, 0, 0, x + 1, rows * 17 + 1, 8, "timber:1.5");
  }
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
    const x0 = Math.round(i * bw) + 2, x1 = Math.round((i + 1) * bw) - 1, y0 = r * 17 + 2, k = hash(i, r, seed);
    if (k > 0.42) {
      const c = ["plum", "red", "sea"][Math.floor(hash(i, r, seed + 1) * 3)];
      g.box(x0, y0 + 13, 8, x1, y0 + 14, 9, "gold:1.75").box(x0, y0 + 1, 8, x1, y0 + 12, 9, (x, y, z) => (z === 9 ? (mod(x - x0, 4) === 0 ? null : `${c}:${y === y0 + 1 ? 1 : 2}`) : `${c}:1`));
    } else {
      const c = ["gold", "green", "rose", "bronze"][Math.floor(hash(r, i, seed + 2) * 4)], m = (x0 + x1) >> 1;
      g.box(m - 5, y0, 3, m + 5, y0 + 9, 4, (x, y) => (Math.abs(x - m) > 4 || y === y0 || y === y0 + 9 ? `${c}:2.25` : "cream:3")).box(m - 2, y0 + 3, 5, m + 1, y0 + 6, 5, `${c}:1.5`);
    }
  }
  return g;
}

// 棚の両面と端。斜めや真横から見たときも、手前に来た棚だけを透かす。
function shelfAt(x: number, z: number) {
  return loose([
    ...[z - 10, z + 10].map(v => ({ from: [x - 1, v] as const, to: [x + 74, v] as const, height: 46 })),
    ...[x - 1, x + 74].map(u => ({ from: [u, z - 10] as const, to: [u, z + 10] as const, height: 46 })),
  ]);
}

export function library(): RoomPlan {
  const W = 16, D = 11, height = 94;
  const skin: Skin = (u, y) => y < 20 ? planks(u, y) : y < 22 ? "gold:1.75"
    : y > height - 6 ? (y === height - 5 ? "gold:1.25" : "lime:2.5") : plaster("sage", 6)(u, y + 40);
  const room = floor([{ x: 0, y: 1, width: W, depth: D - 1 }], wood);
  const windows = [2.2, 5, 7.8].map(x => [Math.round(x * T), 34, 20, 42] as const);
  const n = wall("N", 0, T, W * T, skin, { height });
  const e = wall("E", W * T, T, (D - 1) * T, skin, { height, windows });
  const w = wall("W", 0, D * T, (D - 1) * T, skin, { height, windows });
  const s = front(W * T, D * T, W * T, 8.5 * T, skin, [], height);
  const parts = [room, n, e, w, s];
  [0.35, 5.35, 10.65].forEach((x, i) => put(n, F.shelf(115, 5, "book", { seed: i * 7 + 2, step: 15, y0: 2 }), Math.round(x * T), 0, 1));
  n.pieces.push({ grid: ladder(66), at: [3.6, 12.9].map(x => [x * T, 0, 0.48 * T]) });
  for (const u of [83, 147]) for (const side of [e, w]) lampOn(side, u, 36);

  const books = (seed: number) => F.shelf(72, 3, "book", { seed, step: 13, y0: 2 });
  const near = books(20), far = books(25);
  for (const x of [0.95, 11.95]) for (const y of [4.5, 7.5]) {
    const shelf = shelfAt(x * T, y * T);
    const covered = x > 8 && y > 7;
    put(shelf, covered ? veiled(72, 2, 4) : near, x * T, 0, y * T);
    put(shelf, far, x * T + 72, 0, y * T, Math.PI);
    if (covered) shelf.sign = { text: "小ネタ", w: 20, h: 7, x: x * T + 36, y: 45, z: y * T + 5 };
    parts.push(shelf);
  }
  put(room, F.rug(76, 62, "green"), 8 * T, 0, 7 * T);
  const chairs: Placement[] = [];
  for (const y of [5.5, 8.5]) {
    put(room, longTable(Math.floor(y)), 8 * T, 0, y * T);
    for (const x of [6.8, 8, 9.2]) {
      chairs.push([x * T, 0, (y - 0.95) * T], [x * T, 0, (y + 0.95) * T, Math.PI]);
    }
  }
  room.pieces.push({ grid: F.chair("green"), at: chairs });
  put(room, lectern(), 8 * T, 0, 3.5 * T);
  put(room, globe(10), 5.6 * T, 0, 3.5 * T);
  put(room, globe(7), 10.4 * T, 0, 3.5 * T);
  put(room, F.plant(1), 0.7 * T, 0, 10.3 * T);
  put(room, F.plant(3), 15.3 * T, 0, 10.3 * T);
  doorway(room, 8.5, D);
  // カメラは常に上にあるので、棚板や家具の下面は描かない。
  const visible = parts.map(({ pieces, ...part }) => ({
    ...part, pieces: pieces.map(piece => ({ ...piece, cull: omitBottom })),
  }));
  return { parts: visible, glows: [
    { at: [4 * T, 60, 4 * T], power: 0.9 },
    { at: [12 * T, 60, 4 * T], power: 0.9 },
    { at: [8 * T, 60, 9 * T], power: 0.9 },
  ] };
}
