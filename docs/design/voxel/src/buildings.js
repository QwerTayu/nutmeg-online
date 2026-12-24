// 町の建物。足元の真ん中が原点で、+z が正面。大きさは town.json の区画（1 マス = 23 ボクセル）に合わせる。
import { Grid, hash } from "./grid.js";
import { q, mod, iron, lime, side, sides, walls, cornice, opening, win, rail, door, arcade, awning, lantern, hanging, hip, gable, ring, dome, chimney, planks, plaster } from "./kit.js";

const box = (x0, x1, z0, z1) => ({ x0, x1, z0, z1 });
const pot = (g, x, z, c = "red:3") => { g.box(x - 3, 0, z - 3, x + 2, 6, z + 2, (_, y) => `hide:${y > 4 ? 2 : 1.25}`); for (let i = 0; i < 22; i++) { const a = x - 4 + Math.floor(hash(i, x) * 8), b = z - 4 + Math.floor(hash(i, z, 2) * 8), h = 7 + Math.floor(hash(i, x, z) * 8); g.box(a, 7, b, a + 1, h, b, `grass:${q(0.75 + hash(i, 3) * 1.5)}`); if (i % 3 === 0) g.box(a, h, b, a + 1, h + 1, b + 1, c); } };
// 壁を這う花（ブーゲンビリア）
const vine = (f, a, z, y0, h, c = "violet:2", seed = 1) => { for (let u = a; u <= z; u++) for (let y = 0; y < h; y++) { const m = u >> 1, r = y >> 1, tall = h * (0.4 + 0.6 * hash(m >> 1, seed)); if (y > tall || hash(m, r, seed) < 0.28) continue; const bloom = y > tall * 0.45 && hash(m, r, seed + 2) > 0.5; f.box(u, y0 + y, 1, u, y0 + y, hash(m, r, seed + 4) > 0.6 ? 3 : 2, bloom ? c : `grass:${q(0.75 + hash(m, r, seed + 1) * 1.5)}`); } };

const MUG = ["............", "..wwwwww....", ".wwwwwwww...", ".gggggggbbb.", ".gwgggwg..b.", ".gwgggwg..b.", ".gwgggwg..b.", ".gggggggbbb.", ".gggggggg...", "............", "............", "............"].map(r => r.replaceAll("b", "g"));
const FISH = ["............", "............", "...bbbb.....", "..bbbbbb..b.", ".bbwbbbbbbb.", ".bbbbbbbbbb.", "..bbbbbb..b.", "...bbbb.....", "............", "............", "............", "............"];

// 酒場。正面の右が扉、左は葡萄棚の席
export function tavern() {
  const g = new Grid(-72, 0, -72, 76, 142, 82);
  const back = box(-60, 59, -62, 14), front = box(-12, 61, 15, 60);
  walls(g, back, 0, 84, { mat: "rose", seed: 3, courses: [44] }); walls(g, front, 0, 56, { mat: "rose", seed: 5 });
  const S = side(g, front, "S"), B = side(g, back, "S"), E = side(g, back, "E"), E2 = side(g, front, "E"), W = side(g, back, "W"), W2 = side(g, front, "W"), N = side(g, back, "N");
  hip(g, back, 86, { seed: 3 }); cornice(g, back, 83); cornice(g, front, 55); hip(g, front, 58, { seed: 6, top: 9 });
  door(S, 12, { w: 20, h: 36 }); win(S, 43, 16, { w: 16, h: 22, shut: "sage", box: true });
  for (const u of [-42, -14, 14, 42]) win(B, u, 54, { w: 11, h: 19, shut: "sage", box: u === -42, balcony: u === -14 });
  arcade(B, -56, -14, 0, 2, { h: 34, depth: 4, inside: (u, y) => (y < 10 ? planks(u + 40, y) : u === 0 || y === 20 ? "timber:1" : "pane:1.75") });
  for (const f of [E, W]) for (const u of [-46, -22, 2]) { win(f, u, 54, { shut: "sage" }); win(f, u, 14, { w: 11, h: 20 }); }
  for (const u of [-36, 0, 36]) { win(N, u, 54, { shut: "sage", dark: u === 0 }); win(N, u, 14); }
  win(E2, 38, 15, { w: 14, h: 20, box: true }); win(W2, 44, 16, { w: 12, h: 20 });
  awning(S, 28, 58, 50, 11, ["red:2", "cream:3"]); hanging(S, -4, 34, MUG); lantern(S, 25, 26); lantern(S, -9, 22); lantern(B, -36, 38);
  // 葡萄棚と席
  for (const [x, z] of [[-60, 58], [-20, 58], [-60, 36]]) g.box(x, 0, z, x + 3, 43, z + 3, (_, y) => (y < 5 ? "lime:2" : "timber:1.5"));
  for (let x = -64; x < -13; x += 7) g.box(x, 44, 15, x + 2, 46, 65, "timber:1.75"); for (const z of [36, 58]) g.box(-65, 41, z, -14, 43, z + 2, "timber:1.25");
  for (let x = -65; x < -14; x++) for (let z = 15; z < 66; z++) { const n = hash(x >> 2, z >> 2, 6); if (n > 0.42) { g.set(x, 47, z, `grass:${q(1 + n * 1.5)}`); if (hash(x >> 1, z >> 1, 7) > 0.6) g.set(x, 48, z, "grass:2.5"); if (hash(x >> 2, z >> 2, 8) > 0.86 && (x & 3) < 3 && (z & 3) < 3) g.box(x, 38 + (x & 1), z, x, 43, z, "plum:0.75"); } }
  for (const [x, z] of [[-50, 28], [-28, 46]]) { g.box(x - 7, 15, z - 7, x + 6, 16, z + 6, (a, _, c) => (Math.hypot(a - x + 0.5, c - z + 0.5) < 7.5 ? `timber:${mod(a, 4) ? 2 : 1}` : null)).box(x - 1, 0, z - 1, x, 14, z, "timber:0.75"); g.box(x - 3, 17, z - 2, x - 1, 20, z, "gold:1.5").box(x + 2, 17, z + 1, x + 3, 19, z + 2, "cream:3"); for (const s of [-13, 9]) g.box(x + s, 0, z - 3, x + s + 5, 9, z + 2, (_, y) => (y > 7 ? "timber:2.25" : "timber:1")); }
  chimney(g, 30, -40, 90, 126); pot(g, 32, 72); pot(g, 58, 72, "gold:2.5"); vine(E2, 22, 44, 10, 46);
  return g;
}

// 港の案内所。見張り台つき
export function office() {
  const g = new Grid(-74, 0, -72, 74, 176, 80);
  const main = box(-60, 59, -60, 56), tw = box(22, 58, -58, -22);
  walls(g, main, 0, 78, { mat: "mist", seed: 11, courses: [42] });
  const S = side(g, main, "S");
  cornice(g, main, 77); const flat = hip(g, main, 80, { seed: 12, mat: "red" });
  walls(g, tw, 78, 132, { mat: "lime", seed: 13, plinth: 0, courses: [96] });
  for (const f of sides(g, tw)) { win(f, Math.round(f.mid), 104, { w: 14, h: 20 }); }
  cornice(g, tw, 131, 4); hip(g, tw, 134, { seed: 14, out: 5, rise: 3 });
  g.box(39, 160, -41, 40, 174, -40, "gold:1.5"); for (let i = 0; i < 16; i++) for (let y = 0; y < 9 - (i > 11 ? i - 11 : 0); y++) g.set(41 + i, 173 - y - (i >> 3), -40, y > 2 && y < 6 ? "cream:3" : "sea:2");
  arcade(S, -56, 55, 0, 5, { h: 34, depth: 4, inside: (u, y) => (y < 9 ? planks(u + 40, y) : u === 0 || y === 19 ? "timber:1" : "pane:2") });
  door(S, -12, { w: 18, h: 35, mat: "sea" });
  for (const u of [-46, -23, 0, 23, 46]) win(S, u, 50, { w: 10, h: 19, shut: "navy", balcony: u === 0, box: Math.abs(u) === 46 });
  for (const s of "EWN") { const f = side(g, main, s); for (const u of [-42, -14, 14, 42]) { win(f, u - 2, 50, { shut: "navy", dark: hash(u, 5) > 0.7 }); win(f, u - 2, 13, { w: 11, h: 19 }); } }
  // 錨の紋と、航路の掲示
  const A = ["....gg....", "...g..g...", "....gg....", "..gggggg..", "....gg....", "....gg....", "g...gg...g", "gg..gg..gg", ".gggggggg.", "...gggg..."];
  A.forEach((r, y) => [...r].forEach((c, x) => c === "g" && S.put(-17 + x, 48 - y, 2, "gold:2.25")));
  for (let u = 16; u < 32; u++) for (let y = 24; y < 36; y++) S.put(u, y, 2, "cream:2.5");
  lantern(S, -24, 25); lantern(S, 1, 25); pot(g, -54, 68, "sea:3"); pot(g, 50, 68, "red:3");
  return g;
}

// 市場の商館。長い列柱廊と、縞の日よけ
export function market() {
  const g = new Grid(-126, 0, -56, 126, 132, 62), b = box(-112, 111, -42, 34);
  walls(g, b, 0, 74, { mat: "ochre", seed: 21, courses: [44], t: 7 });
  const S = side(g, b, "S"), C = [["red:2", "cream:3"], ["sea:2", "cream:3"], ["gold:2", "cream:3"], ["green:2", "cream:3"]];
  arcade(S, -110, 109, 0, 8, { h: 33, depth: 6 });
  for (let i = 0; i < 8; i++) {
    const u = -96 + i * 27.5, x = Math.round(u);
    win(S, x, 51, { w: 10, h: 17, kind: "point", shut: i % 2 ? "green" : "sea", box: i % 3 === 1 });
    if (i % 2 === 0) { awning(S, x - 12, x + 12, 41, 15, C[(i / 2) % 4]);
      // 台と品物
      S.box(x - 11, 0, 5, x + 10, 10, 14, (a, y) => (y > 8 ? "timber:2.25" : mod(a, 5) === 0 ? "timber:0.5" : "timber:1.25"));
      for (let k = 0; k < 4; k++) { const c = ["red:3", "gold:2", "green:3", "hide:2", "sea:3", "plum:1"][(i + k) % 6]; S.box(x - 10 + k * 5, 11, 7, x - 7 + k * 5, 11, 12, "rope:1"); for (let m = 0; m < 9; m++) if (hash(m, k, i) > 0.25) S.put(x - 10 + k * 5 + (m % 3) + 0, 12 + (m > 6 ? 1 : 0), 8 + Math.floor(m / 3), c); } }
  }
  for (const s of "EW") { const f = side(g, b, s); for (const u of [-24, 0, 24]) win(f, u - 4, 51, { kind: "point", shut: "sea" }); door(f, -4, { w: 20, h: 34 }); }
  const N = side(g, b, "N"); for (let i = 0; i < 8; i++) { win(N, -96 + i * 27, 51, { kind: "point", shut: "sea" }); win(N, -96 + i * 27, 14, { dark: i % 3 === 0 }); }
  cornice(g, b, 73); hip(g, b, 76, { seed: 22 });
  // 真ん中の破風と、天秤の紋
  const p = box(-20, 19, 10, 38); walls(g, p, 76, 92, { mat: "lime", seed: 24, plinth: 0 }); gable(g, p, 94, { wall: "lime", along: "z", seed: 25 });
  const P = side(g, p, "S"); ["....gg....", "gggggggggg", "g...gg...g", "g...gg...g", "ggg.gg.ggg", ".g..gg..g.", "....gg....", "..gggggg.."].forEach((r, y) => [...r].forEach((c, x) => c === "g" && P.box(-10 + x * 2, 94 - y * 2, 1, -9 + x * 2, 95 - y * 2, 1, "gold:2")));
  return g;
}

// 図書館。尖った窓と、青銅の丸屋根
export function library() {
  const g = new Grid(-74, 0, -72, 74, 178, 84), b = box(-60, 59, -58, 48), p = box(-26, 25, 49, 62);
  walls(g, b, 0, 72, { mat: "sage", seed: 31, courses: [14] }); cornice(g, b, 71); hip(g, b, 74, { seed: 32, top: 9 });
  g.box(-46, 88, -46, 45, 93, 36, (x, y) => `lime:${y === 93 ? 2.75 : 1.75}`);
  ring(g, 0, -4, 33, 94, 118, (u, y, face) => (face && mod(u, 17) > 4 && mod(u, 17) < 13 && y > 97 && y < 113 ? (mod(u, 17) === 8 || y === 105 ? "timber:1" : "pane:2") : y > 115 ? "lime:2.75" : lime(u, y, 3, 2)));
  ring(g, 0, -4, 36, 118, 120, () => "lime:2.5", 8); dome(g, 0, -5, 34, 121, 36); ring(g, 0, -5, 6, 156, 164, (u, y) => (y === 164 ? "lime:2.75" : mod(u, 6) < 3 ? "lime:2" : "pane:2"), 6); dome(g, 0, -5, 7, 165, 8); g.box(-1, 172, -6, 0, 177, -5, "gold:2");
  walls(g, p, 0, 62, { mat: "lime", seed: 34, plinth: 6, t: 6 }); gable(g, p, 63, { wall: "lime", along: "z", seed: 35 });
  const P = side(g, p, "S"); door(P, 0, { w: 22, h: 42, kind: "point", steps: 3 }); lantern(P, -18, 24); lantern(P, 18, 24);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) P.put(-5 + i, 52 + j, 1, i === 4 ? "leather:1" : j === 0 || j === 6 ? "leather:2" : "cream:3");
  for (const s of "SNEW") { const f = side(g, b, s); for (const u of s === "S" ? [-43, 42] : [-42, -14, 14, 42]) win(f, u + (s === "E" || s === "W" ? -5 : 0), 24, { w: 14, h: 38, kind: "point" }); }
  pot(g, -40, 58, "violet:2"); pot(g, 40, 58, "violet:2");
  return g;
}

// 学舎。小さな鐘の壁と、広い窓
export function school() {
  const g = new Grid(-66, 0, -74, 66, 132, 80), b = box(-50, 49, -58, 44);
  walls(g, b, 0, 70, { mat: "ochre", seed: 41, courses: [38] }); cornice(g, b, 69); hip(g, b, 72, { seed: 42 });
  const p = box(-19, 18, 38, 52); walls(g, p, 0, 88, { mat: "lime", seed: 43, t: 6 });
  const P = side(g, p, "S"); door(P, 0, { w: 18, h: 36, mat: "green" }); opening(P, 0, 62, { w: 14, h: 22, depth: 5, inside: () => "navy:0" });
  P.box(-5, 66, -2, 4, 74, 0, (u, y) => (Math.abs(u + 0.5) < 3 + (74 - y) * 0.25 ? "gold:1.75" : null)); gable(g, p, 90, { wall: "lime", along: "z", seed: 44, out: 3 });
  for (const s of "SNEW") { const f = side(g, b, s); for (const u of s === "S" ? [-36, 35] : [-32, 0, 32]) { win(f, u - 4, 44, { w: 14, h: 19, shut: "green", kind: "flat", box: s === "S" }); win(f, u - 4, 13, { w: 14, h: 19 }); } }
  lantern(P, -13, 24); vine(side(g, b, "S"), -50, -44, 10, 52, "gold:2.5", 5); pot(g, 30, 60);
  return g;
}

// 家 1 軒。幅・奥行き・階の数・色を変えて並べる
export function house({ w = 46, d = 46, floors = 2, mat = "rose", shut = "green", seed = 1, roof = "hip", arch = false } = {}) {
  const X = w >> 1, Z = d >> 1, H = 10 + floors * 32, g = new Grid(-X - 14, 0, -Z - 14, X + 14, H + 62, Z + 16), b = box(-X, X - 1, -Z, Z - 1);
  walls(g, b, 0, H, { mat, seed, plinth: 8, courses: floors > 2 ? [40] : [] });
  const n = Math.max(1, Math.floor(w / 24)), kind = arch ? "point" : "round";
  for (const s of "SNEW") {
    const f = side(g, b, s), m = s === "S" || s === "N" ? n : Math.max(1, Math.floor(d / 24)), L = f.u1 - f.u0 + 1;
    for (let k = 0; k < floors; k++) for (let i = 0; i < m; i++) {
      const u = Math.round(f.u0 + (L * (i + 0.5)) / m), v = hash(i, k, seed + s.charCodeAt(0));
      if (k === 0 && s === "S" && i === (seed % m)) { door(f, u, { w: 15, h: 30, mat: ["sea", "green", "red", undefined][seed % 4], steps: 1 }); continue; }
      win(f, u, 14 + k * 32 + (k ? 2 : 0), { w: 9, h: 16, kind, shut: v > 0.25 ? shut : undefined, half: v > 0.7, box: s === "S" && k > 0 && v > 0.45, dark: v < 0.35, balcony: s === "S" && k === floors - 1 && k > 0 && v < 0.45 });
    }
  }
  cornice(g, b, H - 1, 2);
  if (roof === "hip") hip(g, b, H + 2, { seed, out: 5 }); else gable(g, b, H + 2, { seed, wall: mat, along: roof });
  chimney(g, seed % 2 ? X - 14 : -X + 5, -Z + 6, H, H + 30);
  if (seed % 3 === 0) vine(side(g, b, "S"), -X, -X + 9, 8, H - 14, seed % 2 ? "violet:2" : "red:3", seed);
  return g;
}

// 評議会の館。広い石段、尖った列柱、丸屋根
export function council() {
  const g = new Grid(-84, 0, -84, 84, 196, 90), b = box(-68, 67, -66, 44), p = box(-44, 43, 45, 62);
  for (let i = 0; i < 5; i++) g.box(-50 - i * 3, 0, 60, 49 + i * 3, 9 - i * 2, 66 + i * 4, (_, y) => `lime:${y === 9 - i * 2 ? 2.75 : 1.5}`);
  walls(g, b, 0, 82, { mat: "lime", seed: 51, courses: [46], plinth: 14 }); walls(g, p, 10, 74, { mat: "lime", seed: 52, plinth: 0, t: 12 });
  const P = side(g, p, "S"); arcade(P, -42, 41, 10, 5, { h: 44, kind: "point", depth: 10, pier: 5, inside: (u, y) => (y < 32 && Math.abs(u) < 5 ? planks(u + 40, y) : "leather:0.5") });
  cornice(g, p, 73); gable(g, p, 76, { wall: "lime", along: "x", seed: 53, out: 4 });
  for (let i = 0; i < 3; i++) for (let y = 0; y < 26; y++) for (let u = 0; u < 10; u++) if (!(y < 5 && Math.abs(u - 4.5) < 5 - y)) P.put(-37 + i * 32 + u, 34 + y, 3, u === 0 || u === 9 || y > 23 ? "gold:2" : ["red:2", "sea:2", "green:2"][i]);
  cornice(g, b, 81); hip(g, b, 84, { seed: 54, top: 8 }); g.box(-46, 98, -46, 45, 102, 24, (x, y) => `lime:${y === 102 ? 2.75 : 1.75}`);
  ring(g, 0, -11, 36, 103, 130, (u, y, face) => (face && mod(u, 16) > 4 && mod(u, 16) < 12 && y > 107 && y < 125 ? "pane:2" : y > 127 ? "lime:2.75" : lime(u, y, 5, 2)));
  ring(g, 0, -11, 39, 130, 132, () => "lime:2.5", 8); dome(g, 0, -12, 37, 133, 44, "bronze"); ring(g, 0, -12, 7, 175, 184, (u, y) => (y > 182 ? "lime:2.75" : mod(u, 7) < 3 ? "lime:2" : "pane:2"), 7); dome(g, 0, -12, 8, 185, 9, "gold");
  for (const s of "SNEW") { const f = side(g, b, s); for (const u of s === "S" ? [-56, 56] : [-48, -16, 16, 48]) { win(f, u - (s === "E" || s === "W" ? 11 : 0), 54, { w: 11, h: 22, kind: "point" }); win(f, u - (s === "E" || s === "W" ? 11 : 0), 20, { w: 11, h: 20 }); } }
  return g;
}

// 総督府。二段の列柱廊の上に、菱形模様の壁を載せる
export function palace() {
  const g = new Grid(-82, 0, -96, 82, 178, 100), b = box(-66, 65, -80, 72);
  const diaper = (u, y) => { if (y < 78) return lime(u, y, 61, 2.1); const a = mod(u + y, 14), c = mod(u - y, 14), on = a < 2 || c < 2; return on ? "rose:1.5" : a > 6 && a < 9 && c > 6 && c < 9 ? "rose:1.75" : `lime:${q(2.5 + (hash(u >> 3, y >> 2, 6) - 0.5) * 0.4)}`; };
  walls(g, b, 0, 128, { mat: "lime", seed: 61, plinth: 0, t: 8, paint: diaper });
  for (const s of "SEWN") {
    const f = side(g, b, s), L = f.u1 - f.u0;
    arcade(f, f.u0 + 5, f.u1 - 5, 0, Math.round(L / 26), { h: 36, depth: 7 });
    f.box(f.u0 - 1, 40, 1, f.u1 + 1, 43, 2, (_, y) => `lime:${y > 41 ? 2.75 : 1.5}`);
    arcade(f, f.u0 + 5, f.u1 - 5, 46, Math.round(L / 13), { h: 26, kind: "point", depth: 7, pier: 4, inside: (u, y) => (y > 5 ? "leather:0.5" : "lime:1.5") });
    f.box(f.u0 - 1, 75, 1, f.u1 + 1, 78, 2, (_, y) => `lime:${y > 76 ? 2.75 : 1.5}`);
    const n = Math.round(L / 30); for (let i = 0; i < n; i++) win(f, Math.round(f.u0 + (L * (i + 0.5)) / n), 90, { w: 13, h: 27, kind: "point", balcony: s === "S" && i === n >> 1 });
    f.box(f.u0 - 1, 126, 1, f.u1 + 1, 129, 2, (_, y) => `lime:${y > 127 ? 2.75 : 1.75}`);
    for (let u = f.u0; u <= f.u1; u++) for (let y = 130; y < 142; y++) { const k = Math.abs(mod(u - f.u0, 11) - 5), h = 141 - k * 2; if (y <= h && !(k === 0 && y > 134 && y < 137)) f.box(u, y, -1, u, y, 0, `lime:${y === h ? 2.75 : 2.25}`); }
  }
  hip(g, box(-60, 59, -74, 66), 129, { out: 0, seed: 62, run: 4, rise: 2 });
  const S = side(g, b, "S"); door(S, 0, { w: 20, h: 36, steps: 0 }); lantern(S, -14, 24); lantern(S, 14, 24);
  g.box(-1, 154, -4, 0, 177, -3, "gold:1.5"); for (let i = 0; i < 26; i++) for (let y = 0; y < 14; y++) if (!(i > 18 && Math.abs(y - 6.5) < i - 18)) g.set(1 + i, 176 - y - Math.round(Math.sin(i / 4)), -3, y > 4 && y < 9 ? "cream:3" : y < 5 ? "red:2" : "sea:2");
  return g;
}

// 円形闘技場の廃墟。崩れた 2 段の列柱を、草と蔦が覆う
export function arena() {
  const g = new Grid(-102, 0, -92, 102, 92, 92);
  // 外壁の高さは、向きごとに滑らかに変える。北と西が残り、南東が崩れて中が見える
  const M = 24, W = r => (Math.PI * 2 * r) / M, crest = a => { const n = Math.floor(a), t = 0.5 + 0.5 * Math.cos((a / M) * Math.PI * 2 - 0.55); return 16 + t * 68 + (hash(n, 71) - 0.5) * 12; };
  for (const [r, y0, y1] of [[88, 0, 41], [85, 42, 84]]) ring(g, 0, 0, r, y0, y1, (u, y, face) => {
    const w = W(r), n = u / w, a = (n % 1) * w, v = y - y0, top = Math.floor(crest(n) / 7) * 7 + (hash(Math.floor(u / 10), Math.floor(crest(n) / 7), 72) > 0.5 ? 7 : 0);
    if (y > top) return null;
    const dx = Math.abs(a - w / 2); if (v < 30 && dx < 7 && (v < 22 || dx * dx + (v - 22) ** 2 < 52)) return null;
    if (v > 35 && v < 39) return `lime:${v === 38 ? 2.75 : 1.75}`;
    if (dx > w / 2 - 2.5) return `lime:${mod(v, 7) === 0 ? 1.5 : 2.5}`;
    if (v < 32 && dx < 9.5 && dx > 7) return "lime:2.6";
    if (face && y > top - 5 - hash(u >> 1, 73) * 12 && hash(u >> 3, 74) > 0.55) return `grass:${q(1 + hash(u >> 1, y >> 1, 75))}`;
    return lime(u, y, 7, 1.8);
  }, 9);
  // 客席の段と、草の生えた床
  for (let z = -78; z < 79; z++) for (let x = -78; x < 79; x++) { const d = Math.hypot(x, z); if (d > 78) continue; const s = d < 44 ? 0 : Math.floor((d - 44) / 6), a = Math.atan2(x, z), broken = hash(Math.floor(a * 5), s, 75) > 0.8, h = broken ? Math.max(0, s * 4 - 5) : s * 4; if (z > 40 && Math.abs(x) < 14) continue; const m = hash(x >> 2, z >> 2, 76); if (h) g.box(x, Math.max(0, h - 5), z, x, h, z, m > 0.7 ? "grass:1.75" : `lime:${q(1.5 + m)}`); else g.set(x, 0, z, m > 0.45 ? `grass:${q(1.25 + m)}` : "soil:2"); }
  for (const [x, z, h] of [[-30, 10, 30], [-14, -22, 18], [24, -14, 24], [30, 16, 9]]) { g.box(x - 4, 0, z - 4, x + 3, 2, z + 3, "lime:2.5"); ring(g, x, z, 3.5, 3, h, (u, y) => `lime:${mod(u, 3) ? 2.25 : 1.25}`, 9); g.box(x - 4, h + 1, z - 4, x + 3, h + 2, z + 3, "lime:2.5"); }
  return g;
}

// 星見の塔
export function observatory() {
  const g = new Grid(-40, 0, -40, 40, 190, 44);
  ring(g, 0, 0, 29, 0, 12, (u, y) => lime(u, y, 8, 1.75), 6); ring(g, 0, 0, 26, 13, 128, (u, y, f) => { const w = mod(u + Math.floor(y / 24) * 19, 41), v = mod(y, 24); return f && y > 22 && w > 10 && w < 17 && v > 5 && v < 18 ? "pane:2" : f && y > 22 && v === 3 && w > 8 && w < 19 ? "lime:2.75" : (y > 20 && plaster("mist", 81)(u, y)) || lime(u, y, 9); });
  for (const y of [13, 70, 128]) ring(g, 0, 0, 29, y, y + 3, (_, v) => `lime:${v === y + 3 ? 2.75 : 1.75}`, 6);
  ring(g, 0, 0, 31, 132, 133, () => "lime:2.25", 32); ring(g, 0, 0, 31, 134, 142, (u, y) => (y > 140 ? "lime:2.75" : mod(u, 5) < 2 ? "lime:2" : null), 2);
  ring(g, 0, 0, 22, 134, 150, (u, y) => (y > 148 ? "gold:1.5" : "lime:2.25")); dome(g, 0, 0, 23, 151, 26, "sea");
  // 丸屋根の切れ目と望遠鏡
  for (let y = 150; y < 176; y++) for (let x = -4; x < 4; x++) for (let z = 4; z < 26; z++) g.del(x, y, z);
  for (let i = 0; i < 26; i++) { const r = i > 18 ? 4 : 3; for (let a = -r; a < r; a++) for (let b = -r; b < r; b++) if (Math.hypot(a + 0.5, b + 0.5) < r) g.set(a, 152 + i + b, 6 + i, i > 22 || i === 18 ? "gold:2.25" : "gold:1.25"); }
  const f = side(g, box(-26, 25, -26, 25), "S"); f.box(-12, 0, -2, 11, 36, 1, (u, y) => lime(u, y, 2, 2.25)); door(f, 0, { w: 14, h: 30, mat: "sea" });
  return g;
}

// 岬の灯台
export function lighthouse() {
  const g = new Grid(-46, 0, -46, 46, 226, 50);
  g.box(-42, 0, -42, 41, 14, 41, (x, y, z) => (y === 14 ? "lime:2.5" : lime(Math.abs(z) > 40 ? x : z, y, 91, 1.75)));
  for (let y = 15; y < 168; y++) { const r = 31 - Math.floor((y - 15) / 12) * 1.02, red = (y > 58 && y < 82) || (y > 112 && y < 136); ring(g, 0, 0, r, y, y, (u, v, f) => { const w = mod(u, 60); if (f && w > 26 && w < 33 && mod(v, 40) > 14 && mod(v, 40) < 27) return "pane:2"; return red ? plaster("red", 92)(u, v).replace("hide", "red") : `lime:${q(2.5 + (hash(u >> 3, v >> 2, 93) - 0.5) * 0.5 - (mod(v, 7) === 0 ? 0.25 : 0))}`; }, 5); }
  for (let k = 0; k < 6; k++) ring(g, 0, 0, 20 + k, 162 + k, 162 + k, () => "lime:2", 8);
  ring(g, 0, 0, 27, 168, 170, () => "lime:2.75", 28); ring(g, 0, 0, 27, 171, 179, (u, y) => (y > 177 ? iron : mod(u, 6) < 1 ? iron : null), 2);
  ring(g, 0, 0, 14, 171, 196, (u, y) => (y < 174 || y > 194 ? "slate:1" : mod(u, 11) === 0 ? iron : "glow:1.75"), 14); ring(g, 0, 0, 18, 197, 199, () => "slate:1.5", 19); dome(g, 0, 0, 17, 200, 15, "red"); g.box(-1, 215, -1, 0, 225, 0, "gold:2");
  const f = side(g, box(-30, 29, -30, 29), "S"); f.box(-13, 15, -3, 12, 52, 1, (u, y) => lime(u, y, 3, 2.25)); door(f, 0, { w: 14, h: 30, y: 15, mat: "sea", steps: 0 });
  for (let i = 0; i < 7; i++) g.box(-12, 0, 42 + i, 11, 13 - i * 2, 42 + i, (_, y) => `lime:${y === 13 - i * 2 ? 2.75 : 1.5}`);
  return g;
}

// 工房。kind は店（PJ）と作業小屋（TM）。level は 1〜3 段で、階を積まずに造りを凝らす（ADR.md の 2026-12-19）
export function workshop({ kind = "shop", level = 1, mat = "ochre", roof = "red", seed = 1 } = {}) {
  const g = new Grid(-56, 0, -46, 56, 118, 54), shop = kind === "shop", b = box(-42, 41, -30, 26);
  walls(g, b, 0, 44, { mat: shop ? mat : "lime", seed, plinth: shop ? 9 : 0, paint: shop ? undefined : (u, y) => (y < 14 ? lime(u, y, seed, 1.75) : `timber:${mod(y, 6) === 0 ? 0.5 : q(1.5 + (hash(u >> 4, Math.floor(y / 6), seed) - 0.5))}`) });
  const S = side(g, b, "S"), stripes = [`${roof}:2`, "cream:3"];
  if (shop) {
    door(S, -24, { w: 18, h: 32, steps: 1 }); opening(S, 14, 13, { w: 34, h: 23, kind: "flat", depth: 4, rim: 2, inside: (u, y) => (y === 0 ? "timber:1" : y < 9 ? ["red:2", "sea:2", "gold:2", "green:2", "hide:2"][mod(Math.floor((u + 40) / 5) + seed, 5)] : mod(u, 11) === 0 ? "timber:1" : "pane:1.75") });
    S.box(-4, 9, 1, 32, 12, 7, (_, y) => (y === 12 ? "timber:2.25" : "timber:1.25")); awning(S, -5, 33, 42, 12 + (level > 1 ? 3 : 0), stripes); lantern(S, -38, 22);
  } else {
    opening(S, 8, 0, { w: 48, h: 36, kind: "flat", depth: 5, rim: 0, inside: (u, y) => (y < 6 ? "leather:0.5" : (y === 22 || y === 12) ? "timber:1.25" : y > 22 && mod(u, 9) < 3 ? "steel:1.25" : y > 12 && y < 18 && mod(u, 7) < 5 ? ["hide:1.5", "red:1.25", "steel:1"][mod(u >> 3, 3)] : "leather:0.25") });
    S.box(-18, 0, 1, -16, 42, 3, "timber:1.5").box(33, 0, 1, 35, 42, 3, "timber:1.5").box(-20, 38, 1, 37, 42, 4, (_, y) => `timber:${y === 42 ? 2.25 : 1.5}`);
    S.box(-38, 0, 2, -24, 14, 12, (u, y) => (y > 11 ? "timber:2" : mod(u, 5) === 0 ? "timber:0.75" : "timber:1.5")).box(-34, 15, 5, -28, 18, 9, "steel:1.5");
  }
  for (const s of "NEW") { const f = side(g, b, s); for (const u of s === "N" ? [-24, 0, 24] : [-14, 10]) win(f, u, 16, { w: 9, h: 16, shut: level > 1 ? "sea" : undefined }); }
  cornice(g, b, 43, 2); const top = gable(g, b, 45, { mat: roof, wall: shop ? mat : "lime", seed, along: "x", out: 6 });
  if (level > 1) { const d = box(-30, -10, -4, 18); walls(g, d, 52, 68, { mat, seed: seed + 1, plinth: 0, quoin: false }); win(side(g, d, "S"), -20, 54, { w: 9, h: 13 }); gable(g, d, 69, { mat: roof, wall: mat, along: "z", out: 3, seed }); chimney(g, 26, -22, 50, 92); S.box(-42, 47, 7, 41, 48, 8, "gold:1.75"); }
  if (level > 2) { const t = box(14, 38, -24, 0); walls(g, t, 50, 92, { mat: "lime", seed: seed + 2, plinth: 0 }); for (const f of sides(g, t)) win(f, Math.round(f.mid), 72, { w: 11, h: 17, kind: "point" }); cornice(g, t, 91, 2); hip(g, t, 94, { mat: roof, out: 4, rise: 3, seed }); vine(S, 34, 41, 9, 34, "violet:2", seed); pot(g, -44, 34); }
  // 屋根の真ん中の看板。名前は world.js で貼る
  g.box(-27, 53, 21, 26, 69, 23, (x, y) => (x === -27 || x === 26 || y === 53 || y === 69 ? "gold:1.5" : "timber:1"));
  for (const x of [-20, 18]) g.box(x, 46, 17, x + 2, 60, 20, "timber:0.75");
  return Object.assign(g, { top });
}
