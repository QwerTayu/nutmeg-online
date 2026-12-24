// 四季。木・草・花・丘の色は、下の SEASONS の表だけで決める。
// 夏は、町を建てたときの姿そのもの。表には名前だけを置き、何も塗り直さない。空と光（air.js）は季節で変えない。
import { hash } from "./grid.js";

const q = n => Math.round(n * 4) / 4;
// 色の並びは [割合, 素材, 段の下, 段の上]。夏の草の段（0〜3）を、この幅へ移す。割合は、塊ごとに素材を選ぶ比
export const SEASONS = {
  spring: {
    name: "春",
    turf: [[0.6, "grass", 1.1, 3], [0.4, "grass", 1.6, 3]], // 若い草
    trees: [[[1, "grass", 0.9, 3]], [[0.9, "violet", 2.2, 3], [0.1, "grass", 1.5, 2.75]], [[0.85, "violet", 1.75, 2.75], [0.15, "grass", 1.25, 2.5]]], // 若葉・アーモンドの花・花蘇芳
    far: [[[1, "grass", 1.25, 3]], [[1, "violet", 2.2, 3]], [[1, "grass", 0.75, 2.75]]],
    hills: ["grass:2.5", "grass:2.25", "grass:2", "grass:2.75"],
    hedge: [[1, "grass", 0.6, 3]], leaf: [[1, "grass", 0.5, 3]], ivy: [[1, "grass", 0.75, 3]], bloom: ["violet:1.25", 0.35], // 石垣に藤が咲く
    beds: { n: 18, petals: [["red:2.75", "gold:2"], ["gold:2", "cream:3"], ["violet:2", "cream:3"], ["cream:3", "gold:2"]] },
    litter: [0.34, 26], meadow: ["gold:2", "cream:3", "violet:1", "red:3"],
  },
  summer: { name: "夏" },
  autumn: {
    name: "秋",
    turf: [[0.45, "grass", 1, 2.75], [0.3, "gold", 0.6, 1.6], [0.25, "stone", 1, 2.4]], // 色の抜けた草。緑と藁の色を草の束ごとに混ぜる
    trees: [[[0.65, "gold", 0.6, 2.2], [0.35, "ochre", 0.5, 1.9]], [[0.7, "red", 0.75, 2.9], [0.3, "hide", 0.75, 2.25]], [[0.65, "hide", 0.75, 2.4], [0.35, "red", 1, 2.6]]], // 黄・赤・橙
    far: [[[0.7, "gold", 0.5, 2.2], [0.3, "ochre", 0.5, 2]], [[1, "red", 0.75, 2.75]], [[1, "hide", 0.5, 2.25]]],
    hills: ["gold:1.25", "grass:1.75", "stone:1.75", "grass:2.25"],
    hedge: [[0.85, "grass", 0.25, 2.25], [0.15, "ochre", 0.75, 1.75]], leaf: [[0.45, "red", 0.75, 2.5], [0.3, "hide", 0.75, 2.25], [0.25, "grass", 0.75, 2.25]], ivy: [[0.65, "red", 0.75, 2.75], [0.35, "hide", 0.75, 2.25]], bloom: [null],
    beds: { n: 8, petals: [["hide:2", "gold:1.5"], ["violet:1", "gold:2"], ["ochre:2", "hide:1"], ["red:2", "gold:1.5"]] },
    litter: [0.6, 32], drift: 0.45, // 落ち葉。木の下に積もり、石垣の根元へ吹き寄せる
  },
  winter: {
    name: "冬",
    turf: [[0.45, "lime", 0, 1], [0.35, "stone", 0.5, 1.6], [0.2, "grass", 0, 1.25]], // 枯れ草
    trees: null, far: null, // 葉を落とした枝（pieces.js の bare、harbor.js の farBare）
    hills: ["lime:0.5", "stone:0.75", "lime:0.25", "stone:1"],
    hedge: [[1, "grass", 0, 2]], leaf: [[0.55, "leather", 0.5, 1.9], [0.25, "hide", 0.25, 1.1], [0.2, "grass", 0.25, 1.25]], ivy: [[0.7, "leather", 0.5, 1.6], [0.3, "hide", 0.25, 0.9]], bloom: [null],
    beds: null, frost: "mist:2.5", // 敷石の目地に残る雪
  },
};
const pick = (list, h) => { for (const e of list) { if (h < e[0]) return e; h -= e[0]; } return list.at(-1); };
export const hue = (list, level, h) => { const [, m, lo, hi] = pick(list, h); return `${m}:${q(Math.max(0, Math.min(3, lo + ((hi - lo) * level) / 3)))}`; };
// 葉の塗り。素材は 8 ボクセルの塊ごとに選ぶ
export const foliage = (list, seed = 0) => (level, x, y, z) => hue(list, level, hash(x >> 3, y >> 3, (z >> 3) * 5 + seed));

// なめらかな斑。s ボクセルごとの値を滑らかにつなぐ。呼ぶ側で 2 ボクセルにまとめ、縁を階段の形にする
const ease = t => t * t * (3 - 2 * t);
export function blur(x, z, s, seed = 0) {
  const a = Math.floor(x / s), b = Math.floor(z / s), u = ease(x / s - a), v = ease(z / s - b), n = hash(a, b, seed) * (1 - u) + hash(a + 1, b, seed) * u, m = hash(a, b + 1, seed) * (1 - u) + hash(a + 1, b + 1, seed) * u;
  return n * (1 - v) + m * v;
}
// 地面の草。paint は夏の塗り（ground.js の g）。素材の境は大きな斑で、混ざり方は草の束ごとに決める
export const turf = (s, paint) => (x, z) => {
  const level = Number(paint(x, z).split(":")[1]), a = x >> 1, b = z >> 1;
  if (s.meadow && blur(a * 2, b * 2, 34, 50) > 0.5 && hash(a, b, 51) > 0.94) return s.meadow[Math.floor(blur(a * 2, b * 2, 90, 52) * 3 + hash(a, b, 53) * 1.6) % 4]; // 野の花
  // 斑は真ん中の値に寄るので、広げてから割合に当てる
  return hue(s.turf, level, Math.max(0, (blur(a * 2, b * 2, 30, 54) * 0.55 + hash(a, z >> 2, 55) * 0.45 - 0.5) * 1.7 + 0.5));
};
// 木の下に落ちた花びらと葉。2 ボクセルの塊で、幹に近いほど多い。返り値は、置く色の名前か null
export const litter = (s, trees, wall) => {
  const [most, R] = s.litter, near = new Map(), key = (a, b) => a * 64 + b;
  for (const t of trees) for (let a = (t.x - R) >> 6; a <= (t.x + R) >> 6; a++) for (let b = (t.z - R) >> 6; b <= (t.z + R) >> 6; b++) near.set(key(a, b), [...(near.get(key(a, b)) ?? []), t]);
  return (x, z) => {
    const a = x >> 1, b = z >> 1, r = hash(a, b, 71);
    for (const t of near.get(key(x >> 6, z >> 6)) ?? []) { const d = Math.hypot(a * 2 - t.x - 4, b * 2 - t.z - 3) / R; if (d < 1 && r < most * (1 - d)) return hue(t.list, 1.5 + hash(a, b, 72) * 1.5, hash(a, b, 73)); }
    if (s.drift && z >= wall && z < wall + 14 && r < s.drift * (1 - (z - wall) / 14) * (0.3 + blur(x, 0, 40, 74) * 1.4)) return hue(s.trees[Math.floor(blur(x, 0, 60, 75) * 2.9)], 1.5 + hash(a, b, 72) * 1.5, hash(a, b, 73)); // 石垣の根元
    return null;
  };
};
