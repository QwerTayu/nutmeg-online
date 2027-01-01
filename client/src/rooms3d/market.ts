import { WORLD_SCALE } from "@nutmeg/shared";
import { Grid, type PaintAt, hash, mod, q } from "../voxel/grid";
import { lime, plaster, planks } from "../voxel/kit";
import { cargo } from "../town3d-world/harbor";
import { banner, boardFrame, column, counter, disc, plank, rug } from "./furniture";
import { type RoomPlan, doorway, floor, front, lampOn, loose, put, seenFromAbove, wall } from "./rooms";

// 見本（PR #11 の fittings.js と extras.js）から、市場に並ぶ品と天秤を写したもの。
const ball = (g: Grid, cx: number, cy: number, cz: number, r: number, c: PaintAt) => {
  for (let y = -Math.ceil(r); y <= r; y++) {
    const s = Math.sqrt(Math.max(0, r * r - (y + 0.5) ** 2));
    if (s > 0.4) disc(g, cx, cz, s, cy + y, cy + y, c);
  }
  return g;
};
const roll = (g: Grid, cx: number, cy: number, z0: number, z1: number, r: number, c: string) => {
  for (let x = -3; x < 3; x++)
    for (let y = -3; y < 3; y++) {
      const d = Math.hypot(x + 0.5, y + 0.5);
      if (d < r) g.box(cx + x, cy + y, z0, cx + x, cy + y, z1, (_, b, z) => (z === z1 && d < 1 ? "red:1.75" : c));
    }
};
function vendor(kind: "frame" | "paper" | "stamp" | "tale", a: string): Grid {
  const g = new Grid(-28, 0, -20, 28, 64, 26),
    stripe = (x: number) => (mod(Math.floor((x + 30) / 5), 2) ? "cream:3" : a);
  for (const x of [-24, 22]) {
    g.box(x, 0, -15, x + 1, 56, -14, (_, y) => (y < 2 ? "timber:0.75" : "timber:1.5"));
    for (let k = 0; k < 11; k++) g.box(x, 44 + k, -13 + k, x + 1, 45 + k, -13 + k, "timber:1.25");
  }
  for (let z = -18; z < 3; z++) {
    const y = 58 - ((z + 18) >> 2);
    g.box(-27, y, z, 26, y, z, stripe);
  }
  for (let x = -27; x < 27; x++) g.box(x, 50 - (mod(x + 30, 5) === 2 ? 1 : 0), 3, x, 53, 3, stripe(x));
  g.box(-24, 0, 0, 23, 15, 14, (x, y, z) => (y < 2 ? "timber:0.5" : y > 13 ? "timber:1.25" : z === 14 && mod(x, 12) < 2 ? "timber:1" : "timber:1.75")).box(
    -26,
    16,
    -2,
    25,
    17,
    16,
    (x, y, z) => (y === 17 ? plank(x + 60, z, 2.5) : "timber:1.25"),
  );
  g.box(-23, 17, -14, 22, 40, -13, (x, y) => (y > 38 || y < 19 ? "timber:2" : planks(x + 40, y))); // 奥の掛け板
  if (kind === "frame") {
    const F = ["gold:2.25", "red:2", "sea:2", "bronze:2", "plum:2", "steel:2"];
    F.forEach((c, i) => {
      const cx = -16 + (i % 3) * 16,
        cy = 34 - Math.floor(i / 3) * 10,
        round = i % 2;
      for (let x = -5; x < 5; x++)
        for (let y = -4; y < 5; y++) {
          const e = round ? Math.hypot(x + 0.5, y) : Math.max(Math.abs(x + 0.5), Math.abs(y) + 0.5);
          if (e < 5) g.box(cx + x, cy + y, -12, cx + x, cy + y, e > 3.2 ? -10 : -12, e > 3.2 ? c : "cream:2.75");
        }
      if (i % 3 === 0) g.box(cx - 1, cy + 4, -10, cx, cy + 5, -9, "gold:2.75");
    });
    for (const [x, c] of [
      [-18, "red:2"],
      [-2, "gold:2.25"],
      [13, "sea:2"],
    ] as const)
      for (let y = 0; y < 11; y++)
        g.box(x - 5, 18 + y, 10 - (y >> 1), x + 5, 18 + y, 11 - (y >> 1), (u, _, z) =>
          z === 10 - (y >> 1) ? "timber:1" : y < 2 || y > 8 || Math.abs(u - x) > 3 ? c : "cream:3",
        );
  }
  if (kind === "paper") {
    const P: [string, (x: number, y: number) => string | false][] = [
      ["rose:2", (x, y) => mod(x, 4) < 2 && "rose:1.25"],
      ["sage:2", (x, y) => mod(x + y, 6) < 2 && "sage:1"],
      ["mist:2.25", (x, y) => mod(y + (mod(x, 8) < 4 ? 0 : 2), 5) === 0 && "mist:1.25"],
    ];
    P.forEach(([c, f], i) => {
      const x0 = -20 + i * 14;
      g.box(x0, 20, -12, x0 + 11, 37, -12, (x, y) => f(x, y) || c)
        .box(x0 - 1, 37, -12, x0 + 12, 38, -10, "timber:2.5")
        .box(x0 - 1, 19, -12, x0 + 12, 20, -10, "timber:2.5");
    });
    g.box(-22, 18, 0, 0, 25, 12, (x, y, z) => (x === -22 || x === 0 || z === 0 || z === 12 ? (mod(y, 3) === 0 ? "rope:1" : "rope:1.75") : null));
    ["red:2", "sea:2", "ochre:2.25", "sage:2", "plum:2", "rose:2"].forEach((c, i) => {
      const x = -18 + (i % 3) * 7,
        z = 3 + Math.floor(i / 3) * 6,
        h = 31 + ((i * 5) % 6);
      disc(g, x, z, 2.7, 18, h, (_, y) => (y === h ? "cream:3" : y === h - 3 ? "gold:2" : c));
    });
    for (const [x, z, c] of [
      [6, 3, "mist:2"],
      [6, 9, "rose:2.25"],
    ] as const)
      g.box(x, 18, z, x + 17, 21, z + 3, (u, y) => (u === x || u === x + 17 ? "cream:3" : Math.abs(u - x - 8) < 2 ? "gold:2" : c));
    g.box(8, 22, 6, 21, 25, 9, u => (u === 8 || u === 21 ? "cream:3" : Math.abs(u - 14) < 2 ? "gold:2" : "sage:2"));
  }
  if (kind === "stamp") {
    const S = [
        [".#.#.", "#####", "#####", ".###.", "..#.."],
        ["..#..", ".###.", "#####", ".###.", "#...#"],
        [".##..", "####.#", "######", "####.#", ".##.."],
        ["..#..", "..#..", "#####", ".###.", ".#.#."],
      ],
      C = ["red:2.25", "gold:2.25", "sea:2.25", "grass:2.25", "violet:1.5", "rose:2"];
    const sticker = (cx: number, cy: number, k: number, put: (x: number, y: number, c: string) => void) =>
      S[k % 4]!.forEach((r, j) => [...r].forEach((ch, i) => ch === "#" && put(cx + i, cy - j, C[(k * 5 + (cx & 3)) % 6]!)));
    g.box(-21, 20, -12, 20, 37, -12, (x, y) => (x === -21 || x === 20 || y === 20 || y === 37 ? "timber:2.5" : "cream:2.5"));
    for (let i = 0; i < 10; i++) sticker(-18 + (i % 5) * 8, 35 - Math.floor(i / 5) * 8, i, (x, y, c) => g.set(x, y, -11, c));
    for (let n = 0; n < 3; n++)
      for (let v = 0; v < 12; v++) {
        const x0 = -23 + n * 16,
          y = 18 + (v >> 1),
          z = 13 - v;
        g.box(x0, y, z, x0 + 13, y, z, u => (u === x0 || u === x0 + 13 || v === 0 || v === 11 ? "cream:2.25" : "cream:3")).box(
          x0,
          18,
          z,
          x0 + 13,
          y - 1,
          z,
          "timber:1.25",
        );
      }
    for (let n = 0; n < 3; n++)
      for (let i = 0; i < 2; i++)
        sticker(-21 + n * 16 + i * 6, 11, n * 2 + i, (x, y, c) => {
          const v = y - 5;
          g.set(x, 19 + (v >> 1), 13 - v, c);
        });
  }
  if (kind === "tale") {
    // 封をした巻物を升に入れる。中身は買うまで見えない
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 6; i++) {
        const x = -21 + i * 7,
          y = 20 + r * 6;
        g.box(x, y, -12, x + 6, y + 5, -9, (u, v, z) => (u === x || v === y ? "timber:2.25" : z === -12 ? "timber:0.75" : null));
        if (hash(i, r, 3) > 0.25) roll(g, x + 3, y + 3, -11, -8, 1.9, ["rope:2.5", "cream:3", "rose:2.25", "mist:2.25"][(i * 3 + r) % 4]!);
      }
    for (const [x, z, c] of [
      [-19, 3, "red:2"],
      [-9, 8, "sea:2"],
      [2, 3, "gold:2.25"],
      [12, 8, "red:2"],
    ] as const)
      g.box(x, 18, z, x + 11, 20, z + 2, (u, y) =>
        u === x || u === x + 11 ? "rope:1.5" : Math.abs(u - x - 5) < 1 ? c : y === 20 ? "cream:3" : "rope:2.5",
      ).set(x + 5, 21, z + 1, c);
    g.box(16, 18, 2, 21, 18, 6, "timber:1").box(17, 19, 3, 20, 20, 5, "red:1.5").box(18, 21, 4, 19, 25, 4, "gold:2");
  }
  return g;
}

function sacks(seed = 0): Grid {
  const g = new Grid(-16, 0, -12, 16, 22, 12),
    C = ["rope", "cream", "hide"];
  (
    [
      [-8, -2, 13],
      [5, -4, 15],
      [-1, 6, 10],
      [11, 5, 8],
    ] as const
  ).forEach(([cx, cz, h], i) => {
    for (let y = 0; y < h; y++) {
      const r = 6 - Math.abs(y - h * 0.35) * 0.4;
      disc(g, cx, cz, y > h - 3 ? r * 0.6 : r, y, y, (x, b, z) =>
        y === h - 3
          ? "red:1.5"
          : y > h - 3
            ? ["gold:2", "green:2.5", "red:3", "sea:3"][(i + seed) % 4]
            : `${C[(i + seed) % 3]}:${q(1.5 + y / h - (mod(x + z, 5) === 0 ? 0.4 : 0))}`,
      );
    }
  });
  return g;
}

function bolts(): Grid {
  const g = new Grid(-24, 0, -14, 24, 26, 14);
  g.box(-22, 0, -12, 21, 2, 11, (x, y) => (mod(x, 8) === 0 ? "timber:0.75" : y === 2 ? "timber:2" : "timber:1.25"));
  (
    [
      [-8, 0],
      [0, 0],
      [8, 0],
      [-4, 1],
      [4, 1],
      [0, 2],
    ] as const
  ).forEach(([z, k], i) => {
    const cy = 7 + k * 7,
      L = 19 - (i % 3),
      c = ["cream", "cream", "mist", "cream", "rose", "cream"][i];
    for (let y = -4; y < 4; y++)
      for (let w = -4; w < 4; w++) {
        const d = Math.hypot(y + 0.5, w + 0.5);
        if (d < 3.9)
          g.box(-L, cy + y, z + w, L, cy + y, z + w, x =>
            Math.abs(x) === L
              ? d < 1.2
                ? "timber:1"
                : mod(Math.floor(d * 1.5), 2)
                  ? `${c}:1.75`
                  : `${c}:2.75`
              : Math.abs(Math.abs(x) - 12) < 1
                ? "rope:1"
                : `${c}:${y > 1 ? 2.75 : y > -2 ? 2.5 : 1.75}`,
          );
      }
  });
  return g;
}

function materials(): Grid {
  // 積んだ石と材木
  const g = new Grid(-24, 0, -14, 24, 24, 14);
  for (const [x, y, z] of [
    [-22, 0, -8],
    [-10, 0, -8],
    [-22, 0, 2],
    [-10, 0, 2],
    [-16, 7, -4],
    [-20, 14, -4],
  ] as const)
    g.box(x, y, z, x + 10, y + 6, z + 8, (a, b, c) => (a === x || b === y ? "lime:1.25" : `lime:${q(2 + hash(x, z, y) * 0.6)}`));
  for (let i = 0; i < 7; i++) {
    const y = i < 4 ? 0 : 4,
      z = -9 + (i < 4 ? i * 5 : (i - 4) * 5 + 2);
    g.box(4, y, z, 23, y + 3, z + 3, x => (x === 23 ? "timber:3" : `timber:${1.5 + (i % 3) * 0.3}`));
  }
  return g;
}

function balance(): Grid {
  const g = new Grid(-38, 0, -24, 37, 76, 24);
  disc(g, 0, 0, 23, 0, 2, (x, y, z) => (y === 2 ? (Math.hypot(x + 0.5, z + 0.5) > 20 ? "lime:2.75" : "red:1.75") : "lime:1.5"));
  disc(g, 0, 0, 16, 3, 7, (x, y) => (y === 7 ? "lime:2.75" : "lime:2"));
  disc(g, 0, 0, 9, 8, 10, (_, y) => (y === 10 ? "gold:2.25" : "gold:1.5"));
  for (let y = 11; y < 62; y++) disc(g, 0, 0, y < 15 ? 5 - (y - 11) * 0.5 : y > 26 && y < 30 ? 3.6 : 2.4, y, y, x => `gold:${x < 0 ? 2 : 1.5}`);
  ball(g, 0, 65, 0, 4, (_, y) => `gold:${y > 65 ? 2.75 : 2}`);
  for (let x = -29; x < 30; x++) {
    const y = 58 + Math.round(x * 0.1);
    g.box(x, y, -1, x, y + 2, 1, (_, b) => `gold:${b === y + 2 ? 2.5 : 1.5}`);
  }
  for (const s of [-1, 1]) {
    const cx = s * 26,
      top = 58 + Math.round(s * 2.6),
      py = top - 27;
    for (const [a, b] of [
      [-7, -7],
      [7, -7],
      [-7, 7],
      [7, 7],
    ] as const) {
      for (let i = 0; i <= 24; i++) {
        const k = i / 24;
        g.set(cx + Math.round(k * a), top - 1 - i, Math.round(k * b), Math.round(k * 26) & 2 ? "gold:2.25" : "gold:1.25");
      }
    }
    disc(g, cx, 0, 11, py, py, "gold:1.25");
    disc(g, cx, 0, 12, py + 1, py + 1, "gold:2");
    disc(g, cx, 0, 10, py + 1, py + 1, "gold:1.25");
    if (s < 0)
      g.box(cx - 6, py + 2, -5, cx + 1, py + 8, 3, (x, y, z) => (mod(y - py, 3) === 1 ? "timber:1" : "timber:2"))
        .box(cx + 3, py + 2, -2, cx + 7, py + 6, 3, "red:2")
        .box(cx + 4, py + 7, -1, cx + 6, py + 7, 2, "red:2.75");
    else
      for (const [x, z, h] of [
        [-5, -4, 6],
        [1, -5, 8],
        [-2, 2, 5],
        [5, 1, 4],
      ] as const)
        disc(g, cx + x, z, 3, py + 2, py + 1 + h, (_, y) => (y === py + 1 + h ? "bronze:2.75" : mod(y, 2) ? "bronze:1.25" : "bronze:2"));
  }
  return g;
}

const T = WORLD_SCALE.voxelsPerTile;

// 見本（PR #11 の halls.js）の市場。天秤を囲む円形の石張り。
function paving(x: number, z: number): string {
  const dx = x - 8 * T,
    dz = z - 5.9 * T,
    d = Math.hypot(dx + 0.5, dz + 0.5);
  if (d < 40)
    return d > 37
      ? "red:1.5"
      : d > 34
        ? "lime:2.5"
        : `stone:${q(2 + (hash(Math.floor((Math.atan2(dz, dx) * 8) / Math.PI), Math.floor(d / 9)) - 0.5) * 0.6)}`;
  if (x % T === 0 || z % T === 0) return "lime:1.25";
  return (Math.floor(x / T) + Math.floor(z / T)) & 1 ? `rope:${q(1.75 + hash(x >> 3, z >> 3, 3) * 0.4)}` : `lime:${q(2 + hash(x >> 3, z >> 3, 4) * 0.35)}`;
}

export function market(): RoomPlan {
  const room = floor([{ x: 0, y: 1, width: 16, depth: 8 }], paving);
  const upper = plaster("ochre", 3);
  const skin = (u: number, y: number) =>
    y < 20 ? lime(u, y, 4, 1.75) : y < 22 ? "red:1.75" : y > 74 ? (y === 75 ? "gold:1.25" : "lime:2.5") : upper(u, y + 40);
  const windows = [1.6, 4, 6.4].map(x => [Math.round(x * T), 36, 18, 28] as const);
  const n = wall("N", 0, T, 16 * T, skin, { height: 80 });
  const e = wall("E", 16 * T, T, 8 * T, skin, { height: 80, windows });
  const w = wall("W", 0, 9 * T, 8 * T, skin, { height: 80, windows });
  put(n, boardFrame(52, 38), 8 * T, 25, 1);
  for (const [side, a, b] of [
    [e, "sea", "gold"],
    [w, "gold", "red"],
  ] as const) {
    put(side, banner(a), Math.round(2.8 * T), 26, 1);
    put(side, banner(b), Math.round(5.2 * T), 26, 1);
    for (const z of [0.5, 7.5]) lampOn(side, Math.round(z * T), 34);
  }
  const exits = [4.5, 8.5, 11.5];
  const parts = [room, n, e, w, front(16 * T, 9 * T, 16 * T, exits.map(x => x * T), skin, [], 80)];
  // 家具の四辺と視線の交わりを調べ、手前に来たものだけを透かす。
  function stand(grid: Grid, x: number, z: number, y = 0, turn = 0): void {
    const a = x * T + grid.min[0],
      b = z * T + grid.min[2],
      height = grid.size[1] + y;
    const r = a + grid.size[0],
      d = b + grid.size[2];
    const part = loose([
      { from: [a, b], to: [r, b], height },
      { from: [a, d], to: [r, d], height },
      { from: [a, b], to: [a, d], height },
      { from: [r, b], to: [r, d], height },
    ]);
    put(part, grid, x * T, y, z * T, turn);
    parts.push(part);
  }
  for (const x of [5.45, 10.55]) stand(column(76), x, 1.4);
  // 奥の板の前まで両脇を通れるように、幅を 2 マスに収める。
  stand(counter(23), 8, 2.5);
  stand(balance(), 8, 5.9);
  for (const [kind, c, x] of [
    ["frame", "red:2", 1.6],
    ["paper", "green:2", 4.15],
    ["stamp", "sea:2", 11.85],
    ["tale", "plum:2", 14.4],
  ] as const)
    stand(vendor(kind, c), x, 1.95);
  for (const [x, z, c, goods] of [
    [2.3, 4.9, "green", materials()],
    [2.3, 7.5, "red", sacks()],
    [13.7, 4.9, "sea", bolts()],
    [13.7, 7.5, "red", cargo(1)],
  ] as const) {
    put(room, rug(32, 20, c), x * T, 0, z * T);
    stand(goods, x, z, 1);
  }
  stand(sacks(1), 14.8, 7.7, 1, 0.3);
  for (const x of exits) doorway(room, x, 9);
  return {
    parts: seenFromAbove(parts),
    glows: [
      { at: [3 * T, 60, 5 * T], power: 1 },
      { at: [13 * T, 60, 5 * T], power: 1 },
      // 真下の天秤を避け、ほかの 2 つと同じ列に吊る。
      { at: [8 * T, 60, 6 * T], power: 0.8, hanger: [8 * T, 5 * T] },
    ],
  };
}
