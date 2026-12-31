import { Grid, hash } from "../voxel/grid";
import { type Block, type Side, arcade, awning, chimney, cornice, door, gable, hanging, hip, lantern, lime, mod, opening, planks, q, side, sides, walls, win } from "../voxel/kit";

// 町の建物。足元の真ん中が原点で、+z が正面（地図の南）。大きさは town.json の区画（1 マス = 23 ボクセル）に合わせる。
// 見本（docs/design/voxel/src/buildings.js）のうち、今の地図に建っている酒場・港の案内所と、工房を写したもの。
// 市場や灯台などの、まだ建っていない建物は、建てるとき（town.json の built を true にするとき）に写す。

export const box = (x0: number, x1: number, z0: number, z1: number): Block => ({ x0, x1, z0, z1 });
// 花の鉢
export function pot(g: Grid, x: number, z: number, c = "red:3"): void {
  g.box(x - 3, 0, z - 3, x + 2, 6, z + 2, (_, y) => `hide:${y > 4 ? 2 : 1.25}`);
  for (let i = 0; i < 22; i++) {
    const a = x - 4 + Math.floor(hash(i, x) * 8), b = z - 4 + Math.floor(hash(i, z, 2) * 8), h = 7 + Math.floor(hash(i, x, z) * 8);
    g.box(a, 7, b, a + 1, h, b, `grass:${q(0.75 + hash(i, 3) * 1.5)}`);
    if (i % 3 === 0) g.box(a, h, b, a + 1, h + 1, b + 1, c);
  }
}
// 壁を這う花（ブーゲンビリア）
function vine(f: Side, a: number, z: number, y0: number, h: number, c = "violet:2", seed = 1): void {
  for (let u = a; u <= z; u++) for (let y = 0; y < h; y++) {
    const m = u >> 1, r = y >> 1, tall = h * (0.4 + 0.6 * hash(m >> 1, seed));
    if (y > tall || hash(m, r, seed) < 0.28) continue;
    const bloom = y > tall * 0.45 && hash(m, r, seed + 2) > 0.5;
    f.box(u, y0 + y, 1, u, y0 + y, hash(m, r, seed + 4) > 0.6 ? 3 : 2, bloom ? c : `grass:${q(0.75 + hash(m, r, seed + 1) * 1.5)}`);
  }
}

const MUG = ["............", "..wwwwww....", ".wwwwwwww...", ".gggggggggg.", ".gwgggwg..g.", ".gwgggwg..g.", ".gwgggwg..g.", ".gggggggggg.", ".gggggggg...", "............", "............", "............"];

// 酒場。正面の右が扉、左は葡萄棚の席
export function tavern(): Grid {
  const g = new Grid(-72, 0, -72, 76, 142, 82);
  const back = box(-60, 59, -62, 14), front = box(-12, 61, 15, 60);
  walls(g, back, 0, 84, { mat: "rose", seed: 3, courses: [44] });
  walls(g, front, 0, 56, { mat: "rose", seed: 5 });
  const S = side(g, front, "S"), B = side(g, back, "S"), E = side(g, back, "E"), E2 = side(g, front, "E"), W = side(g, back, "W"), W2 = side(g, front, "W"), N = side(g, back, "N");
  hip(g, back, 86, { seed: 3 });
  cornice(g, back, 83);
  cornice(g, front, 55);
  hip(g, front, 58, { seed: 6, top: 9 });
  door(S, 12, { w: 20, h: 36 });
  win(S, 43, 16, { w: 16, h: 22, shut: "sage", box: true });
  for (const u of [-42, -14, 14, 42]) win(B, u, 54, { w: 11, h: 19, shut: "sage", box: u === -42, balcony: u === -14 });
  arcade(B, -56, -14, 0, 2, { h: 34, depth: 4, inside: (u, y) => (y < 10 ? planks(u + 40, y) : u === 0 || y === 20 ? "timber:1" : "pane:1.75") });
  for (const f of [E, W]) for (const u of [-46, -22, 2]) {
    win(f, u, 54, { shut: "sage" });
    win(f, u, 14, { w: 11, h: 20 });
  }
  for (const u of [-36, 0, 36]) {
    win(N, u, 54, { shut: "sage", dark: u === 0 });
    win(N, u, 14);
  }
  win(E2, 38, 15, { w: 14, h: 20, box: true });
  win(W2, 44, 16, { w: 12, h: 20 });
  awning(S, 28, 58, 50, 11, ["red:2", "cream:3"]);
  hanging(S, -4, 34, MUG);
  lantern(S, 25, 26);
  lantern(S, -9, 22);
  lantern(B, -36, 38);
  // 葡萄棚と席
  for (const [x, z] of [[-60, 58], [-20, 58], [-60, 36]] as const) g.box(x, 0, z, x + 3, 43, z + 3, (_, y) => (y < 5 ? "lime:2" : "timber:1.5"));
  for (let x = -64; x < -13; x += 7) g.box(x, 44, 15, x + 2, 46, 65, "timber:1.75");
  for (const z of [36, 58]) g.box(-65, 41, z, -14, 43, z + 2, "timber:1.25");
  for (let x = -65; x < -14; x++) for (let z = 15; z < 66; z++) {
    const n = hash(x >> 2, z >> 2, 6);
    if (n <= 0.42) continue;
    g.set(x, 47, z, `grass:${q(1 + n * 1.5)}`);
    if (hash(x >> 1, z >> 1, 7) > 0.6) g.set(x, 48, z, "grass:2.5");
    if (hash(x >> 2, z >> 2, 8) > 0.86 && (x & 3) < 3 && (z & 3) < 3) g.box(x, 38 + (x & 1), z, x, 43, z, "plum:0.75");
  }
  for (const [x, z] of [[-50, 28], [-28, 46]] as const) {
    g.box(x - 7, 15, z - 7, x + 6, 16, z + 6, (a, _, c) => (Math.hypot(a - x + 0.5, c - z + 0.5) < 7.5 ? `timber:${mod(a, 4) ? 2 : 1}` : null)).box(x - 1, 0, z - 1, x, 14, z, "timber:0.75");
    g.box(x - 3, 17, z - 2, x - 1, 20, z, "gold:1.5").box(x + 2, 17, z + 1, x + 3, 19, z + 2, "cream:3");
    for (const s of [-13, 9]) g.box(x + s, 0, z - 3, x + s + 5, 9, z + 2, (_, y) => (y > 7 ? "timber:2.25" : "timber:1"));
  }
  chimney(g, 30, -40, 90, 126);
  pot(g, 32, 72);
  pot(g, 58, 72, "gold:2.5");
  vine(E2, 22, 44, 10, 46);
  return g;
}

// 錨の紋
const ANCHOR = ["....gg....", "...g..g...", "....gg....", "..gggggg..", "....gg....", "....gg....", "g...gg...g", "gg..gg..gg", ".gggggggg.", "...gggg..."];

// 港の案内所。見張り台つき
export function office(): Grid {
  const g = new Grid(-74, 0, -72, 74, 176, 80);
  const main = box(-60, 59, -60, 56), tw = box(22, 58, -58, -22);
  walls(g, main, 0, 78, { mat: "mist", seed: 11, courses: [42] });
  const S = side(g, main, "S");
  cornice(g, main, 77);
  hip(g, main, 80, { seed: 12, mat: "red" });
  walls(g, tw, 78, 132, { mat: "lime", seed: 13, plinth: 0, courses: [96] });
  for (const f of sides(g, tw)) win(f, Math.round(f.mid), 104, { w: 14, h: 20 });
  cornice(g, tw, 131, 4);
  hip(g, tw, 134, { seed: 14, out: 5, rise: 3 });
  g.box(39, 160, -41, 40, 174, -40, "gold:1.5");
  for (let i = 0; i < 16; i++) for (let y = 0; y < 9 - (i > 11 ? i - 11 : 0); y++) g.set(41 + i, 173 - y - (i >> 3), -40, y > 2 && y < 6 ? "cream:3" : "sea:2");
  arcade(S, -56, 55, 0, 5, { h: 34, depth: 4, inside: (u, y) => (y < 9 ? planks(u + 40, y) : u === 0 || y === 19 ? "timber:1" : "pane:2") });
  door(S, -12, { w: 18, h: 35, mat: "sea" });
  for (const u of [-46, -23, 0, 23, 46]) win(S, u, 50, { w: 10, h: 19, shut: "navy", balcony: u === 0, box: Math.abs(u) === 46 });
  for (const s of ["E", "W", "N"] as const) {
    const f = side(g, main, s);
    for (const u of [-42, -14, 14, 42]) {
      win(f, u - 2, 50, { shut: "navy", dark: hash(u, 5) > 0.7 });
      win(f, u - 2, 13, { w: 11, h: 19 });
    }
  }
  // 錨の紋と、航路の掲示
  ANCHOR.forEach((row, y) => [...row].forEach((c, x) => { if (c === "g") S.put(-17 + x, 48 - y, 2, "gold:2.25"); }));
  for (let u = 16; u < 32; u++) for (let y = 24; y < 36; y++) S.put(u, y, 2, "cream:2.5");
  lantern(S, -24, 25);
  lantern(S, 1, 25);
  pot(g, -54, 68, "sea:3");
  pot(g, 50, 68, "red:3");
  return g;
}

// 工房の扉の真ん中の u。工房の扉のマス（shared/src/town-map.ts の withWorkshops）の真ん中は、区画の真ん中から半マス（11.5）左にある。
export const WORKSHOP_DOOR = -12;
// 工房の看板の、名前を貼る面。幅・高さ・真ん中の場所（ボクセル）。
export const WORKSHOP_NAME = { width: 50, height: 14, at: [0, 61.5, 24.1] } as const;
// 工房の屋根と日よけに塗る素材。置くときに、ギルドの色に替える（shape.ts の Tint）。
export const GUILD_PAINT = "plum";

export type WorkshopStyle = {
  // shop = 店（PJ のギルド）、shed = 作業小屋（TM のギルド）
  readonly kind: "shop" | "shed";
  // 1〜3 段。階を積まずに造りを凝らす（ADR.md の 2026-12-19）
  readonly level: number;
  // 店の壁の素材。
  readonly mat: string;
  readonly seed: number;
};
// 工房。見本では扉と作業場の口が区画の左の端に寄っていて、今の地図の扉のマスと合わないので、扉のマスの真ん前に寄せた。
export function workshop({ kind, level, mat, seed }: WorkshopStyle): Grid {
  const g = new Grid(-56, 0, -46, 56, 118, 54), shop = kind === "shop", b = box(-42, 41, -30, 26), roof = GUILD_PAINT;
  walls(g, b, 0, 44, {
    mat: shop ? mat : "lime", seed, plinth: shop ? 9 : 0,
    paint: shop ? undefined : (u, y) => (y < 14 ? lime(u, y, seed, 1.75) : `timber:${mod(y, 6) === 0 ? 0.5 : q(1.5 + (hash(u >> 4, Math.floor(y / 6), seed) - 0.5))}`),
  });
  const S = side(g, b, "S");
  if (shop) {
    door(S, WORKSHOP_DOOR, { w: 18, h: 32, steps: 1 });
    // 品物を並べた窓と、その前の台
    opening(S, 20, 13, {
      w: 30, h: 23, kind: "flat", depth: 4, rim: 2,
      inside: (u, y) => (y === 0 ? "timber:1" : y < 9 ? ["red:2", "sea:2", "gold:2", "green:2", "hide:2"][mod(Math.floor((u + 40) / 5) + seed, 5)] : mod(u, 11) === 0 ? "timber:1" : "pane:1.75"),
    });
    S.box(4, 9, 1, 37, 12, 7, (_, y) => (y === 12 ? "timber:2.25" : "timber:1.25"));
    // 見本では 2 段目から 3 ボクセル長い。店の前のマスに立つ人の頭に当たるので、1 段目の長さのままにする。
    awning(S, 3, 40, 42, 12, [`${roof}:2`, "cream:3"]);
    win(S, -34, 16, { w: 8, h: 16 });
    lantern(S, -26, 24);
  } else {
    // 左にのれんの掛かった入り口、右に開いた作業場。道具を掛けた壁が見える
    opening(S, WORKSHOP_DOOR, 0, { w: 20, h: 37, kind: "flat", depth: 6, rim: 3, inside: (u, y) => (y < 3 ? "timber:2" : mod(u, 5) === 0 ? "timber:0.5" : "timber:1") });
    S.box(-25, 37, 1, 1, 39, 5, "timber:2.25");
    // のれんは壁の面より奥に掛け、店の前に立つ人の頭に当てない
    for (let u = -22; u < -2; u++) if (mod(u + 22, 7) !== 6) S.box(u, 17, -1, u, 36, -1, (_, y) => (y > 24 && y < 28 ? "cream:3" : `${roof}:${mod(u + 22, 7) === 0 ? 1.5 : 2}`));
    S.box(-24, 0, 2, 0, 0, 7, "lime:2.5");
    lantern(S, -28, 24);
    opening(S, 19, 0, {
      w: 32, h: 34, kind: "flat", depth: 5, rim: 0,
      inside: (u, y) => (y < 6 ? "leather:0.5" : y === 22 || y === 12 ? "timber:1.25" : y > 22 && mod(u, 9) < 3 ? "steel:1.25" : y > 12 && y < 18 && mod(u, 7) < 5 ? ["hide:1.5", "red:1.25", "steel:1"][mod(u >> 3, 3)] : "leather:0.25"),
    });
    S.box(1, 0, 1, 3, 40, 3, "timber:1.5").box(35, 0, 1, 37, 40, 3, "timber:1.5").box(-1, 36, 1, 39, 40, 4, (_, y) => `timber:${y === 40 ? 2.25 : 1.5}`);
    S.box(-41, 0, 2, -30, 14, 8, (u, y) => (y > 11 ? "timber:2" : mod(u, 5) === 0 ? "timber:0.75" : "timber:1.5")).box(-38, 15, 3, -33, 18, 7, "steel:1.5");
    // 上から見ても入り口が分かるよう、扉の前の地面に、ギルドの色の敷物を敷く
    S.box(-22, 0, 6, -3, 0, 18, (u, _, d) => (u < -20 || u > -5 || d < 8 || d > 16 ? "cream:3" : `${roof}:2`));
  }
  for (const s of ["N", "E", "W"] as const) {
    const f = side(g, b, s);
    for (const u of s === "N" ? [-24, 0, 24] : [-14, 10]) win(f, u, 16, { w: 9, h: 16, shut: level > 1 ? "sea" : undefined });
  }
  cornice(g, b, 43, 2);
  gable(g, b, 45, { mat: roof, wall: shop ? mat : "lime", seed, along: "x", out: 6 });
  if (level > 1) {
    const d = box(-30, -10, -4, 18);
    walls(g, d, 52, 68, { mat, seed: seed + 1, plinth: 0, quoin: false });
    win(side(g, d, "S"), -20, 54, { w: 9, h: 13 });
    gable(g, d, 69, { mat: roof, wall: mat, along: "z", out: 3, seed });
    chimney(g, 26, -22, 50, 92);
    S.box(-42, 47, 7, 41, 48, 8, "gold:1.75");
  }
  if (level > 2) {
    const t = box(14, 38, -24, 0);
    walls(g, t, 50, 92, { mat: "lime", seed: seed + 2, plinth: 0 });
    for (const f of sides(g, t)) win(f, Math.round(f.mid), 72, { w: 11, h: 17, kind: "point" });
    cornice(g, t, 91, 2);
    hip(g, t, 94, { mat: roof, out: 4, rise: 3, seed });
    vine(S, 34, 41, 9, 34, "violet:2", seed);
    pot(g, 38, 31);
  }
  // 屋根の真ん中の看板。名前は labels.ts で貼る
  g.box(-27, 53, 21, 26, 69, 23, (x, y) => (x === -27 || x === 26 || y === 53 || y === 69 ? "gold:1.5" : "timber:1"));
  for (const x of [-20, 18]) g.box(x, 46, 17, x + 2, 60, 20, "timber:0.75");
  return g;
}

// 左右を裏返した格子。西側の工房は、扉のマスが右に寄る。
export function mirrored(g: Grid): Grid {
  const [x0, y0, z0] = g.min, [w, h, d] = g.size;
  const out = new Grid(-x0 - w, y0, z0, -x0 - 1, y0 + h - 1, z0 + d - 1);
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const id = g.data[(y * d + z) * w + x]!;
    if (id) out.set(-x0 - 1 - x, y0 + y, z0 + z, g.names[id]);
  }
  return out;
}

// 建設予定地。四隅の杭と、地面に置いた縄。中は歩けるので、人の通るところには、地面の縄のほか何も置かない。
// 幅と奥行きはマスの数。原点は敷地の真ん中。
export function site(tilesWide: number, tilesDeep: number): Grid {
  const X = Math.floor((tilesWide * 23) / 2) - 2, Z = Math.floor((tilesDeep * 23) / 2) - 2, g = new Grid(-X - 1, 0, -Z - 1, X, 12, Z);
  const rope = (u: number) => (mod(u, 6) < 4 ? `rope:${mod(u, 6) < 2 ? 1 : 2}` : null);
  for (const z of [-Z, Z - 1]) g.box(-X, 0, z, X - 1, 0, z, x => rope(x));
  for (const x of [-X, X - 1]) g.box(x, 0, -Z, x, 0, Z - 1, (_x, _y, z) => rope(z));
  for (const x of [-X - 1, X - 2]) for (const z of [-Z - 1, Z - 2]) g.box(x, 0, z, x + 2, 11, z + 2, (_, y) => `timber:${y > 9 ? 3 : 2}`);
  return g;
}
// 建設予定地の札。敷地の手前の端の、2 マス離れたマスの角に柱を立て、人の頭より高く板を渡す。
// 大きさはボクセルで、y は板の真ん中の高さ、depth は板の真ん中から面までの厚み。
export const SITE_BOARD = { width: 62, height: 18, y: 51, depth: 2.1 } as const;
// 札の、柱 2 本の真ん中の場所。原点は敷地の真ん中。柱がマスの角に来るように、横が奇数のマスの敷地では半マスずらす。
export const siteBoardAt = (tilesWide: number, tilesDeep: number): readonly [x: number, z: number] => [tilesWide % 2 ? -12 : 0, Math.round((tilesDeep * 23) / 2)];
export function siteBoard(tilesWide: number, tilesDeep: number): Grid {
  const [c, front] = siteBoardAt(tilesWide, tilesDeep), g = new Grid(c - 33, 0, front - 3, c + 32, 63, front + 2);
  for (const x of [c - 24, c + 22]) g.box(x, 0, front - 1, x + 1, 62, front, (_, y) => `timber:${mod(y, 15) === 7 ? 0.75 : 1.5}`);
  g.box(c - 33, 41, front - 2, c + 32, 61, front + 1, (x, y) => (x === c - 33 || x === c + 32 || y === 41 || y === 61 ? "timber:2" : "timber:1"));
  return g.box(c - 33, 62, front - 3, c + 32, 63, front + 2, (_, y) => `red:${y === 63 ? 2.5 : 1.5}`);
}
