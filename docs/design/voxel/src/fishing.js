// 釣りの道具・魚・魚拓・図鑑の棚。船着場や桟橋で釣れ、季節と時刻で釣れる魚が変わる（WORLD_CONCEPT.md）。
// 釣った魚は、図書館の図鑑と、自分の部屋に飾る魚拓になる。通貨にはならない。
import * as THREE from "three";
import { Grid, solidify, hash, color } from "./grid.js";
import { q, mod, iron, planks, plaster, tileOf, side, walls, door } from "./kit.js";
import { paint } from "./ground.js";
import { halos } from "./air.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { CAST } from "./outfits.js";
import { stool, wallLamp } from "./furniture.js";
import { label, pet } from "./extras.js";
import * as Port from "./harbor.js";

// 魚の一覧。季節と時刻の割り当ては案。1 つの季節に 3 種、1 つの時刻にも 3 種になるように散らした。
// 大きさは ART の絵の 1 文字が 1 ボクセル。thick は体の半分の厚み、pec は胸びれ [左, 下, 長さ, 高さ]、tone は絵の文字ごとの色
export const FISH = {
  madai: { name: "真鯛", season: "春", time: "朝", thick: 2.4, pec: [8, 4, 5, 3], tone: { K: "red:2", D: "red:2.75", M: "rose:2.25", L: "rose:2.75", B: "cream:2.75", S: "sea:2.75", G: "red:1.5", E: "gold:2.25", P: "dark:0", f: "red:2.5", r: "red:1.5", t: "red:2.75", u: "red:1.25" } },
  mebaru: { name: "目張", season: "春", time: "夕", thick: 2.7, pec: [8, 3, 4, 3], tone: { K: "leather:0.5", D: "leather:1.75", M: "leather:2.25", L: "stone:2.25", B: "stone:3", S: "leather:1", G: "leather:0.25", E: "gold:2", P: "dark:0", f: "leather:1.75", r: "leather:0.5", t: "leather:1.75", u: "leather:0.75" } },
  hotaruika: { name: "蛍烏賊", season: "春", time: "夜", thick: 2.2, lit: "Sb", tone: { K: "rose:0.25", M: "rose:1", S: "sea:3", E: "cream:3", P: "dark:0", f: "rose:1.75", a: "rose:0.5", c: "rose:0.25", b: "sea:3" } },
  tobiuo: { name: "飛魚", season: "夏", time: "昼", thick: 1.9, tone: { K: "sea:1.25", D: "sea:1.75", M: "steel:1.75", L: "steel:2.5", B: "cream:3", G: "sea:0.5", E: "cream:3", P: "dark:0", f: "sea:2.25", r: "sea:1.25", t: "sea:2", u: "sea:1" } },
  aji: { name: "鯵", season: "夏", time: "夕", thick: 2, pec: [7, 3, 4, 2], tone: { K: "bronze:0.75", D: "bronze:1.5", M: "steel:2", L: "steel:2.5", B: "cream:3", S: "dark:0.5", Z: "gold:1.75", G: "slate:1.5", E: "gold:2.5", P: "dark:0", f: "gold:1.5", r: "gold:1", t: "gold:2", u: "gold:1.25" } },
  tako: { name: "蛸", season: "夏", time: "夜", thick: 3.4, tone: { M: "red:2", S: "red:2.5", E: "gold:2.5", P: "dark:0", a: "red:1.75", o: "rose:3" } },
  sake: { name: "鮭", season: "秋", time: "朝", thick: 2.8, pec: [8, 3, 5, 2], tone: { K: "bronze:0.5", D: "sage:0.75", M: "sage:1.75", L: "cream:2", B: "cream:3", S: "bronze:0", R: "red:2", G: "bronze:0", E: "gold:2.5", P: "dark:0", f: "sage:0.5", r: "bronze:0.25", t: "sage:0.75", u: "bronze:0.25" } },
  haze: { name: "鯊", season: "秋", time: "昼", thick: 2, pec: [6, 2, 4, 3], tone: { K: "stone:1.5", D: "stone:2", M: "stone:2.5", L: "cream:2.5", S: "stone:1", G: "stone:0.75", E: "cream:3", P: "dark:0", f: "rope:2.25", r: "stone:1.25", t: "rope:2.25", u: "stone:1.25" } },
  sanma: { name: "秋刀魚", season: "秋", time: "夜", thick: 1.5, tone: { K: "navy:2.25", M: "steel:2.5", L: "steel:2.75", B: "cream:3", S: "sea:2", Y: "gold:2", G: "slate:2", E: "cream:3", P: "dark:0", f: "slate:2", t: "slate:2.25", u: "navy:2" } },
  hirame: { name: "平目", season: "冬", time: "朝", thick: 1.3, pec: [8, 5, 4, 2], tone: { K: "leather:1", D: "leather:1.5", M: "leather:1.75", S: "rope:1.25", G: "leather:0.25", E: "gold:2", P: "dark:0", f: "leather:2.25", r: "leather:1.25", t: "leather:2", u: "leather:1" } },
  kawahagi: { name: "皮剥", season: "冬", time: "昼", thick: 1.7, pec: [9, 6, 3, 3], tone: { K: "dark:2", D: "dark:2.75", S: "dark:1.5", G: "dark:1", E: "gold:2.5", P: "dark:0", f: "gold:1.75", r: "gold:1", t: "gold:1.75", u: "gold:1" } },
  fugu: { name: "河豚", season: "冬", time: "夕", thick: 5, pec: [6, 4, 4, 3], tone: { K: "slate:1", S: "slate:0", B: "cream:3", G: "rose:1.5", E: "cream:3", P: "dark:0", f: "hide:2", r: "hide:1.25", t: "hide:2", u: "hide:1" } },
  // 冬の夜に、まれに釣れる 1 種。釣れるまで図鑑には出さない
  ankou: { name: "提灯鮟鱇", season: "冬", time: "夜", rare: true, thick: 4.8, tone: { K: "plum:0.5", D: "plum:1", M: "plum:1.5", S: "plum:2", G: "red:0.5", W: "cream:3", E: "sea:3", P: "dark:0", f: "plum:1.75", t: "plum:1.75", u: "plum:0.75", l: "plum:1" } },
};
const SEASON = { 春: "rose", 夏: "sea", 秋: "hide", 冬: "mist" };
// 横から見た絵。左が頭。大文字は体（背 K・体側 D M・腹 L B・模様 S・えら G・目 E P）、小文字はひれと腕
const ART = {
  madai: ["......r..r..r...........", ".....rfr.fr.fr..........", "....rfrfrfrfrfrf.......u", "....KKKKKKKrfrfrf.....tu", "...KDDDDDDDKKKfrf....ttu", "..KDDDDDSDDDDDKKff..ttu.", ".KDEEEDGDDSDDDDDKKf.ttu.", ".KDEPEDGDSDDDSDDDDKttu..", "KDDEEEDGDDDDDDDSDDDttu..", "GGMMMMMGMMSMMMMMMMMttu..", ".GMMMMGMMMMMMMSMMM.ttu..", ".LLLLLGLLLLLLLLLff..ttu.", "..LLLLLLLLLLLLLfrf..ttu.", "...BBBBBBBBBB.frf....ttu", "....BBBBBBB...ff......tu", "......rf...............u"],
  mebaru: ["....r.r.r........", "....frfrfrf......", "...KKKKKKffrff...", "..KDDSDDSKKKfrf..", ".KDEEEDSDDSDKf.uu", "KDDEPEDSDDSDDKttu", "KDDEEEDSDDSDDDttu", "GGGMMMMMSMMSMMttu", ".MMMMMMMSMMSMKttu", "..LLLLLLLLLLf..uu", "...BBBBBBB.frf...", "....ff.....ff...."],
  hotaruika: ["....ff...................", "...ffff............aaaa..", "..fffMMMMMMMMM.EE.a....a.", ".ffMMSMMMSMMMSKEPaa.ccccb", "fMMMMMMMMMMMMMKMMacc.....", "MMSMMMSMMMSMMMKMMaaaaaaab", "fMMMMMMMMMMMMMKMMacc.....", ".ffMMSMMMSMMMSKEPaa.ccccb", "..fffMMMMMMMMM.EE.a....a.", "...ffff............aaaa..", "....ff..................."],
  tobiuo: ["....................u.", "...................tu.", "..............ff..tu..", "..KKKKKKKKKKKKfffttu..", ".KEEKKKKKKKKKKKKKtu...", "KDEPDGDDDDDDDDDDDtu...", "GMMMMGMMMMMMMMMMMttu..", ".LLLLLLLLLLLLL.ff.ttu.", "...BBBBBBBB....f...ttu", "........f...........tu", ".....................u"],
  aji: ["......r...........", ".....frf........u.", ".....fff.fff...tu.", "...KKKKKKKffff.tu.", "..KKDDDDDDKKKf.tu.", ".KEEEDGDDDDDDKKt..", "KDEPEDSDDDDDDDDt..", "GMEEEMGMMZZZZZZt..", ".GMMMMGZZMMMMM.tu.", "..LLLLLLLLLLff.tu.", "...BBBBBB.ffff.tu.", ".....f..........u."],
  tako: [".........MMMMM..........", ".......MMMMMMMMM........", "......MMMSMMMMMMM.......", "......MMMMMMMSMMM.......", "......MMSMMMMMMMM.......", ".......MMMMMMMMM........", ".......EEEMMMEEE........", "..aa...EPEMMMEPE...aa...", ".a..a..MMMMMMMMM..a..a..", ".a.oaaaMMMMMMMMMaaao..a.", ".aa.ooaaaMMMMMaaaoo..aa.", "....aaaooaaaaaooaaaa....", "..aaaoo.aaoaoaa.ooaaa...", ".aaoo..aao.a.oaa..ooaa..", ".ao...aao.aao.oaa...oa..", ".aa..aao..ao...oaa.aaa..", "..aaaa...aaa....aaaa...."],
  sake: [".............rr...........", "............rffr..........", ".......KKKKKKKKKKKK....tu.", "....KKKSKKSKKSKKSKKKff.ttu", "..KKDDDDDDDDDDDDDDDDKKtttu", ".KDEEDDGDRDDDRDDDRDDDKtttu", "KDDEPDDGDRRDDRRDDRRDDDttu.", "KDDDDDDGDDRDDDRDDDRDDDttu.", "K.GGGGDGMMRMMMRMMMRMMKttu.", "..K..MMGMMMMMMMMMMMMK.tttu", ".KMMMMLLLLLLLLLLLLLLff.ttu", "..KMMMLBBBBBBBBBBBB.rf.tu.", ".......BBBBBBBBB....f.....", ".........rf..............."],
  haze: ["......r.....r.......", "......fr....frfr....", "..EE..frfr..frfrfr..", ".KEPKKKKKKKKKKKK..u.", "KDDDDGDDSDDDSDDDKKtu", "KDDDDGDSSDDSSDDSDDtu", "GGGMMGMMSMMMSMMMKKtu", ".LLLLLLLLLLLLLL...u.", "..LLLLL.....frfr....", "....ff.............."],
  sanma: ["........................tu", "..................ff...tu.", "...KKKKKKKKKKKKKKKKf.f.tu.", ".KKKKKKKKKKKKKKKKKKKKKKt..", "YKEEKGKKKKKKKKKKKKKKKKKt..", "YMEPMGMMMSMMMSMMMSMMMMMt..", ".YLLLGLLLLLLLLLLLLLLL.tu..", "...BBBBBBBBBBBBBBBf.f..tu.", ".......................tu.", "........................tu"],
  hirame: ["........rfrfrfrf.......", ".....rfrfrfrfrfrfrf....", "....fKKKKKKKKKKKKfrf...", "...KKDDDDDDDDDDDDKKfr..", "..KEEDDSDDDDSDDDDDDKK.u", ".KDEPDDDDDSDDDDSDDDDKtu", "KDDDDGDDDDDDDSDDDDDDDtu", "GGDEEGDDSDDDDDDDDSDDDtu", ".GGEPDGDDDDSDDDSDDDDKtu", "..MMMMGDDDDDDDDDDDDKKtu", "...MMMMGDDDSDDDDDKKfr.u", "....fMMMMMMMMMMMMfrf...", ".....rfrfrfrfrfrfrf....", "........rfrfrfrf......."],
  kawahagi: [".......r............", ".......r............", ".......rf...........", "......KKKK..........", ".....KDDDDKKfrfr....", "....KDDDSSDDKKrfrf..", "...KDEEEDDSSDDKK....", "..KDDEPEDDDSSDDDK.tu", "KKDDDEEEGDDDSSDDDttu", "GKDDDDDDGDDSSDDDDttu", ".KKDDDDDGDSSDDDDDttu", "...KDDDDDSSDDDDK..tu", "....KDDDDSDDDKK.....", ".....KDDDDDDKKrfrf..", "......KDDDDKfrfr....", ".......KKKK.........", "........KK.........."],
  fugu: [".....KKKKK......", "...KKKKKKKKK.f..", "..KKSSKKKKSSKff.", ".KEEEKKSKKKKKff.", ".KEPEKKKKSSKKKtu", "GKEEEKKKKKKKKKtu", "GBBBBBBBBBBBBBtu", ".BBBBBBBBBBBBf..", "..BBBBBBBBBBBff.", "...BBBBBBBBB....", ".....BBBBB......"],
  ankou: ["...lll............", "..l...ll..........", "........l.........", ".........KKKKK....", "......KKKDDDDKK...", "....KKDDDDSDDDDKff", "...KDEEDDDDDDDDKff", "..KDDEPDDDDDSDDDK.", ".KKKKDDDDSDDDDDDKt", ".WGWGWKDDDDDDSDDDt", "..GGGGWKDDDDDDDDDt", "K.WGWGGKDDSDDDDSDt", "KKKWGWGKDDDDSDDDKt", ".KMMKKWKDDDDDDDKf.", "..KMMMMMMDDDDKKff.", "....KKKMMMMKK....."],
};
const body = c => c >= "A" && c <= "Z", span = k => [ART[k][0].length, ART[k].length];
for (const k of Object.keys(FISH)) FISH[k].size = span(k); // 大きさ [長さ, 高さ]。絵から出す
// 表へ 1 マス出す文字（目・ぜいご・腕の厚み）
const RAISE = { E: 1, P: 1, Z: 1, a: 1, o: 1 };
// 絵を立体に起こす。体は列ごとの楕円に膨らませ、ひれは 1 の厚みのまま残す。原点は下の真ん中、見せる面は +z
function carve(kind) {
  const { thick, tone, pec, lit = "" } = FISH[kind], art = ART[kind], [W, H] = span(kind), x0 = -(W >> 1), g = new Grid(x0 - 1, -1, -14, x0 + W, H + 3, 14); g.spark = [];
  const at = (x, y) => art[H - 1 - y]?.[x] ?? ".", tall = Array.from({ length: W }, (_, x) => { const ys = art.map((_, y) => y).filter(y => body(at(x, y))); return ys.length ? [ys[0], ys.at(-1)] : null; }), top = Math.max(...tall.map(t => (t ? t[1] - t[0] + 1 : 0)));
  const wide = (x, y) => { const t = tall[x]; if (!t || y < t[0] || y > t[1]) return 0; const h = (t[1] - t[0] + 1) / 2; return Math.round(thick * Math.min(1, (h * 2) / top + 0.15) * Math.sqrt(Math.max(0, 1 - ((y - (t[0] + t[1]) / 2) / (h + 0.2)) ** 2))); };
  const tint = (c, x, y) => { const [m, s] = tone[c].split(":"), n = hash(x >> 1, y >> 1, H); return `${m}:${q(Math.max(0, Math.min(3, Number(s) + ("KDML".includes(c) ? (n > 0.84 ? 0.25 : n < 0.14 ? -0.25 : 0) : 0))))}`; };
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
    const c = at(x, y); if (c === ".") continue;
    const w = Math.max(0, (body(c) ? wide(x, y) : 0) + (RAISE[c] ?? 0) - (kind === "ankou" && c === "G" ? 2 : 0)); g.box(x0 + x, y, -w, x0 + x, y, w, tint(c, x, y));
    if (lit.includes(c)) g.spark.push([x0 + x, y, w + 1]);
    if (kind === "fugu" && "KB".includes(c) && x % 3 === 1 && y % 3 === 1) g.set(x0 + x, y, w + 1, c === "K" ? "slate:2" : "cream:2").set(x0 + x, y, -w - 1, "cream:2"); // 膨れたときのとげ
  }
  if (pec) { const [a, b, l, h] = pec; for (const s of [-1, 1]) for (let i = 0; i < l; i++) for (let j = 0; j < h; j++) if (i + j < l + h - 2 && j >= i - l + 2) g.set(x0 + a + i, b + h - 1 - j - (i >> 1), s * (wide(a, b + 1) + 1 + (i > l / 2 ? 1 : 0)), mod(j, 2) ? tone.r : tone.f); }
  // 飛魚の翼（胸びれ）と、鮟鱇の灯り
  if (kind === "tobiuo") for (const s of [-1, 1]) for (let i = 0; i < 10; i++) for (let c = 0; c < 6 - (i >> 2); c++) g.set(x0 + (s > 0 ? 6 : 10) + Math.floor(i * 0.9) + c, 5 + i, s * (2 + (i >> 1)), i === 9 ? "sea:2.75" : c & 1 ? "sea:1.25" : "sea:2.25");
  if (kind === "ankou") g.box(x0 + 1, H - 5, -1, x0 + 3, H - 3, 1, (x, y, z) => (Math.abs(x - x0 - 2) + Math.abs(y - H + 4) + Math.abs(z) > 2 ? null : "glow:2"));
  return g;
}
const made = {}, grid = kind => (made[kind] ??= carve(kind)), glow = new THREE.MeshBasicMaterial({ vertexColors: true });
export function fish(kind) {
  const g = grid(kind), o = solidify(g);
  if (g.spark.length) { const s = new Grid(-14, -1, -6, 14, 20, 6); g.spark.forEach(([x, y, z]) => s.set(x, y, z, "sea:3").set(x, y, -z, "sea:3")); const m = solidify(s).children[0]; m.material = glow; m.castShadow = m.receiveShadow = false; o.add(m); }
  return o;
}
const each = (g, f) => { const [w, , d] = g.size; g.data.forEach((c, i) => { if (c) f((i % w) + g.min[0], Math.floor(i / (w * d)) + g.min[1], (Math.floor(i / w) % d) + g.min[2], g.names[c]); }); };
const paste = (to, g, x, y, z) => { each(g, (a, b, c, n) => to.set(a + x, b + y, c + z, n)); return to; };
// 正面から見える面の色。魚拓と絵札は、これを平らに写す
const front = kind => { const m = new Map(); each(grid(kind), (x, y, z, c) => { const o = m.get(x * 100 + y); if (!o || o[2] < z) m.set(x * 100 + y, [x, y, z, c]); }); return [...m.values()]; };
// 墨の濃淡。魚ごとに、いちばん暗い所を濃く、明るい所を紙の地に残す。輪郭だけは薄墨で閉じる
const SUMI = ["dark:0.25", "dark:1", "dark:1.75", "dark:2.5", "mist:1", "mist:1.75"];
function inked(kind) {
  const px = front(kind), on = new Set(px.map(([x, y]) => x * 100 + y)), L = px.map(p => { const k = color(p[3]); return Math.sqrt(k.r * 0.3 + k.g * 0.59 + k.b * 0.11); }), lo = Math.min(...L), hi = Math.max(...L);
  return px.map(([x, y], i) => [x, y, Math.floor(((L[i] - lo) / (hi - lo)) * 6.5)]).filter(([x, y, n]) => n < 6 || [100, -100, 1, -1].some(d => !on.has(x * 100 + y + d))).map(([x, y, n]) => [x, y, SUMI[Math.min(5, n)]]);
}
const text = (to, lines, w, h, x, y, z, size, o = {}) => { const m = label(lines, w, h, { bg: "#f6f0e2", ink: "#1e1c2a", size, ...o }); m.position.set(x, y, z); m.receiveShadow = true; to.add(m); return m; };

// 魚拓。和紙に墨で写した実物大の魚と朱の落款を、額に入れて壁に掛ける。背面が z = 0、原点は下の真ん中
export function print(kind, by = "octocat") {
  const f = FISH[kind], px = front(kind), n = f.name.length, [fw, fh] = [span(kind)[0], Math.max(...px.map(p => p[1])) + 1], W = fw + 19, H = Math.max(fh + 14, n * 5 + 16), a = -(W >> 1), g = new Grid(a - 1, -1, 0, a + W, H + 7, 3), out = new THREE.Group();
  g.box(a, 0, 0, a + W - 1, H - 1, 3, (x, y, z) => { const e = Math.min(x - a, a + W - 1 - x, y, H - 1 - y); return e < 2 ? `timber:${y > H - 3 ? 2.5 : y < 2 ? 1 : e ? 1.5 : 2}` : z === 0 ? "timber:1" : e === 2 && z < 3 ? `${SEASON[f.season]}:1.25` : z === 1 ? "cream:3" : null; });
  const dx = a + 5 + (fw >> 1), dy = 7 + ((H - 14 - fh) >> 1);
  for (const [x, y, c] of inked(kind)) if (hash(x >> 1, y >> 1, 9) < 0.96) g.set(x + dx, y + dy, 1, c);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) g.set(s * (7 - i), H + (i >> 1), 1, "rope:1.5"); g.box(-1, H + 2, 0, 1, H + 4, 2, "gold:1.75");
  const cx = a + W - 7, top = H - 5; ["rrrrr", "r.r.r", "rrr.r", "r.rrr", "rrrrr"].forEach((r, j) => [...r].forEach((c, i) => c === "r" && g.set(cx - 2 + i, top - n * 5 - 2 - j, 1, "red:2.25")));
  out.add(solidify(g)); text(out, [...f.name], 5, n * 5, cx + 0.5, top - n * 2.5, 2.1, 56); text(out, [`${by} ${f.season}の${f.time}`], 24, 4, a + 16.5, 5.4, 2.1, 36); return out;
}
// 図書館の図鑑の棚。季節ごとに 1 段。標本（real）と絵札（card）を並べ、まだ釣っていない魚は型の影だけを見せる。
// 大きさと原点は、図書館の本棚 shelf(115, 5)（halls.js）にそろえた
export function album(got = { madai: "real", mebaru: "real", tobiuo: "card", aji: "real", haze: "real", sanma: "card", hirame: "real" }) {
  const g = new Grid(0, 0, 0, 115, 82, 12), out = new THREE.Group(), kinds = Object.keys(FISH).filter(k => !FISH[k].rare);
  g.box(0, 0, 0, 115, 79, 0, x => `timber:${mod(x, 6) === 0 ? 0.25 : 0.75}`); for (let r = 0; r <= 4; r++) g.box(0, 1 + r * 19, 0, 115, 2 + r * 19, 9, (_, y, z) => `timber:${z === 9 ? 2 : 1.25}`); for (const x of [0, 15, 48, 81, 114]) g.box(x, 0, 0, x + 1, 79, 9, "timber:1.5");
  Object.entries(SEASON).forEach(([s, c], i) => {
    const y = 3 + (3 - i) * 19;
    g.box(4, y, 1, 12, y + 14, 8, (x, b, z) => (b === y + 14 ? "cream:2.5" : b === y + 2 || b === y + 12 ? "gold:1.75" : `${c}:${x === 4 || x === 12 ? 1 : 1.75}`)); text(out, [s], 7, 7, 8.5, y + 7.5, 9.15, 72);
    kinds.filter(k => FISH[k].season === s).forEach((k, j) => {
      const x0 = 17 + j * 33, cx = x0 + 15, [w, h] = span(k), dy = y + ((17 - Math.min(17, h)) >> 1), how = got[k];
      g.box(x0, y, 1, x0 + 30, y + 16, 3, `rope:${how ? 1.75 : 1.25}`); if (how === "card") g.box(cx - 15, y + 1, 4, cx + 15, y + 15, 4, (x, b) => (Math.abs(x - cx) === 15 || b === y + 1 || b === y + 15 ? "gold:1.5" : "cream:3"));
      if (how === "real") each(grid(k), (x, b, z, n) => z >= 0 && g.set(cx + x, dy + b, 4 + z, n)); else for (const [x, b, , n] of front(k)) if (b < 17) how ? g.set(cx + x, dy + b, 5, n) : g.cut(cx + x, dy + b, 2, cx + x, dy + b, 3).set(cx + x, dy + b, 1, "dark:0.5");
      g.box(cx - 8, y - 3, 10, cx + 7, y, 10, how ? "gold:1.5" : "timber:1"); if (how) text(out, [FISH[k].name], 14, 3.4, cx, y - 1, 11.15, 36);
    });
  });
  out.add(solidify(g)); return out;
}

// 釣り竿。握り・糸巻き・元の握りまでが 11。桟橋では先を曲げるので、n = 11 で手元だけを作る
export function rod(n = 42, c = "red") {
  const g = new Grid(-4, -1, -2, 4, n + 1, 7);
  g.box(-1, 0, -1, 0, 10, 0, (_, y) => (y === 0 ? "dark:1.5" : y > 3 && y < 7 ? "slate:1.5" : `rope:${y & 1 ? 1.25 : 1.75}`)); for (let y = 2; y < 9; y++) for (let z = 1; z < 7; z++) if (Math.hypot(y - 5, z - 3.5) < 3) g.box(-2, y, z, 1, y, z, x => (x === -2 || x === 1 ? "gold:1.75" : "cream:2.5")); g.box(2, 5, 3, 2, 5, 4, "slate:1").box(2, 6, 4, 3, 7, 4, "leather:1.5");
  for (let y = 11; y <= n; y++) { const b = mod(y - 11, 8) === 0; g.box(y < 21 ? -1 : 0, y, 0, 0, y, 0, b ? "gold:2.25" : `${c}:${y < 21 ? 1.75 : 2.25}`); if (b) g.set(0, y, 1, "steel:2"); } return g;
}
// 浮き。水面が y = 0
export function bob() { const g = new Grid(-4, -5, -4, 3, 8, 3); for (let y = -3; y < 3; y++) { const r = Math.sqrt(9.5 - (y + 0.5) ** 2); g.box(-3, y, -3, 2, y, 2, (x, _, z) => (Math.hypot(x + 0.5, z + 0.5) < r ? (y < 0 ? "cream:3" : y === 0 ? "red:1.5" : "red:2.5") : null)); } return g.box(-1, 3, -1, 0, 5, 0, "gold:2").box(-1, 6, -1, 0, 7, 0, "red:3"); }
// 手桶。full は水と魚が入ったもの（尾を上に出し、取っ手は後ろへ倒す）
export function pail(full = true) {
  const g = new Grid(-9, 0, -9, 8, 24, 8), put = (y, r0, r1, c) => { for (let x = -8; x < 8; x++) for (let z = -8; z < 8; z++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < r1 && d >= r0) g.set(x, y, z, typeof c === "function" ? c(x, z) : c); } };
  for (let y = 0; y < 11; y++) { const r = 5.6 + y * 0.12; put(y, y ? r - 1.6 : 0, r, (x, z) => (y === 10 ? "timber:2.5" : `timber:${mod(Math.floor((Math.atan2(z + 0.5, x + 0.5) * 9) / Math.PI), 2) ? 1.6 : 2}`)); if (y === 2 || y === 7) put(y, r - 0.4, r + 0.9, "slate:1.5"); }
  if (full) put(8, 0, 5, "water:1.25"); for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI, c = Math.round(Math.cos(a) * 7), h = Math.round(Math.sin(a) * 7), t = i > 9 && i < 15 ? "leather:1.5" : "rope:1.25"; full ? g.box(c - 1, 11, -h - 1, c, 11, -h, t) : g.box(c - 1, 11 + h, -1, c, 11 + h, 0, t); }
  if (full) for (const [k, cx, cz, up] of [["aji", -2, 1, 12], ["sanma", 3, -2, 8]]) each(grid(k), (x, y, z, n) => { const X = cx + 5 - y, Y = x + up, Z = cz + z; if (Y > 8 && (Y > 11 || Math.hypot(X + 0.5, Z + 0.5) < 5)) g.set(X, Y, Z, n); });
  return g;
}
// 道具箱。蓋を開け、糸・浮き・重り・針を見せる
export function chest() {
  const g = new Grid(-12, 0, -9, 12, 20, 8), C = ["red:2.25", "gold:2", "sea:2.25", "green:2.5", "red:2.25"];
  g.box(-10, 0, -5, 9, 6, 5, (x, y, z) => { const e = (x === -10 || x === 9) + (z === -5 || z === 5); return e === 2 ? "gold:1.5" : e ? `leather:${y === 6 ? 2.25 : 1.25}` : y < 3 ? "leather:0.5" : x === -4 || x === 3 || (z === 0 && x < -4) ? "timber:1.75" : null; });
  for (const [z, c] of [[-4, "red"], [1, "green"]]) g.box(-9, 3, z, -5, 7, z + 3, (x, y) => (x === -9 || x === -5 ? "rope:2" : `${c}:${y & 1 ? 1.75 : 2.25}`));
  [[-3, -3], [0, -4], [-2, 1], [1, 2]].forEach(([x, z], i) => g.box(x, 3, z, x + 1, 6, z + 1, (_, y) => (y > 4 ? C[i] : "cream:3"))); g.box(5, 3, -4, 6, 4, -2, "slate:1.5").box(7, 3, -1, 8, 4, 0, "slate:2").box(4, 3, 2, 7, 4, 3, "sea:3").box(8, 3, 2, 8, 5, 3, "red:2.5");
  g.box(-10, 7, -7, 9, 17, -6, (x, y) => (x === -10 || x === 9 || y === 17 ? "leather:2" : "leather:1.25")).box(-8, 8, -5, 7, 15, -5, "rope:1.5"); for (let i = 0; i < 4; i++) g.box(-7 + i * 4, 9, -4, -6 + i * 4, 13, -4, (_, y) => (y > 11 ? C[i + 1] : y > 9 ? "cream:3" : "steel:1")); return g.box(-1, 3, 6, 0, 6, 6, "gold:2.25").box(-3, 18, -7, 2, 18, -6, "gold:1.5");
}
// 餌の箱。土の虫と小海老を分け、蓋を半分ずらす
export function bait() {
  const g = new Grid(-8, 0, -5, 13, 8, 5); g.box(-7, 0, -4, 6, 4, 4, (x, y, z) => (x === -7 || x === 6 || Math.abs(z) === 4 || x === 0 ? `timber:${y === 4 ? 2.5 : 1.5}` : y > 2 ? null : x < 0 ? `soil:${hash(x >> 1, z >> 1) > 0.5 ? 0.5 : 0}` : "mist:2.5"));
  for (const [x, z, a, b] of [[-6, -2, 3, 0], [-4, 1, 0, 2], [-2, -3, 0, 2], [-6, 2, 1, 0]]) g.box(x, 3, z, x + a, 3, z + b, "rose:2.25"); for (const [x, z] of [[1, -3], [2, 0], [1, 2]]) g.box(x, 3, z, x + 1, 3, z + 1, "red:3"); return g.box(4, 5, -4, 12, 5, 4, (x, _, z) => (x === 12 || Math.abs(z) === 4 ? "timber:2.75" : "timber:2.25"));
}
// たも網。柄は +y へ伸び、袋は +z へふくらむ（柄を寝かせて持つと下がる）
export function net(n = 24) {
  const g = new Grid(-9, -1, -2, 9, n + 18, 11), cy = n + 8; g.box(-1, 0, -1, 0, n, 0, (_, y) => (y < 6 ? (y & 1 ? "leather:1" : "leather:1.5") : y > n - 3 ? "gold:1.5" : "timber:2"));
  for (let i = 0; i < 48; i++) { const a = (i / 24) * Math.PI; g.box(Math.round(Math.cos(a) * 7.4), cy + Math.round(Math.sin(a) * 7.4), -1, Math.round(Math.cos(a) * 7.4), cy + Math.round(Math.sin(a) * 7.4), 0, "slate:2"); }
  for (let z = 1; z < 10; z++) { const r = 6.8 * Math.sqrt(1 - (z / 10.5) ** 2); for (let i = 0; i < 48; i++) if (mod(z, 3) === 0 || mod(i, 4) === 0) { const a = (i / 24) * Math.PI; g.set(Math.round(Math.cos(a) * r), cy + Math.round(Math.sin(a) * r), z, mod(z, 3) ? "cream:2.75" : "cream:2"); } } return g.box(-3, cy, 10, 3, cy, 10, "cream:2.5").box(0, cy - 3, 10, 0, cy + 3, 10, "cream:2.5");
}
// 手さげの灯り。(x, y, z) が左の下の奥。幅 6・高さ 10
const lamplet = (g, x, y, z) => g.box(x, y, z, x + 5, y, z + 5, iron).box(x + 1, y + 1, z + 1, x + 4, y + 6, z + 4, (a, _, c) => ((a - x) % 3 === 1 && (c - z) % 3 === 1 ? iron : "glow:1.5")).box(x, y + 7, z, x + 5, y + 7, z + 5, iron).box(x + 2, y + 8, z + 2, x + 3, y + 9, z + 3, "gold:1.75");
const ripple = r => { const g = new Grid(-r, 0, -r, r, 1, r); for (let x = -r; x < r; x++) for (let z = -r; z < r; z++) { const d = Math.hypot(x + 0.5, z + 0.5); if (d < r && d > r - 1.2 && hash(x >> 2, z >> 2, r) > 0.2) g.set(x, 0, z, "water:2"); } return g; };

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), DOWN = V(0, -1, 0), ease = (u, a, b) => { const k = Math.max(0, Math.min(1, (u - a) / (b - a))); return k * k * (3 - 2 * k); };
// 竿の先と糸。折れ線の 1 本ずつに箱を当て、毎回置き直す
function strings(n) {
  const o = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), n), m = new THREE.Matrix4(), r = new THREE.Quaternion(), d = V(0, 0, 0); let k = 0; o.castShadow = true; o.frustumCulled = false;
  return Object.assign(o, { begin() { k = 0; }, end() { o.count = k; o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true; }, line(p, w, tint) { for (let i = 1; i < p.length && k < n; i++, k++) { const l = d.subVectors(p[i], p[i - 1]).length(); o.setMatrixAt(k, m.compose(p[i].clone().add(p[i - 1]).multiplyScalar(0.5), r.setFromUnitVectors(UP, d.normalize()), V(w, l + 0.2, w))); o.setColorAt(k, color(tint(i))); } } });
}
// 手を、胴の座標の 1 点へ伸ばす。s は 1 が左腕、-1 が右腕。ひじは外の下へ逃がす
function reach(n, s, to) {
  const arm = n[s > 0 ? "armL" : "armR"], d = to.clone().sub(arm.position), l = Math.max(2, Math.min(8.95, d.length())); d.normalize();
  const b = Math.acos((l * l - 9) / (8 * l)), out = V(s * 0.7, -1, -0.3), e = out.addScaledVector(d, -out.dot(d)).normalize().multiplyScalar(Math.sin(b)).addScaledVector(d, Math.cos(b));
  arm.quaternion.setFromUnitVectors(DOWN, e); n[s > 0 ? "foreL" : "foreR"].quaternion.setFromUnitVectors(DOWN, d.multiplyScalar(l).addScaledVector(e, -4).normalize().applyQuaternion(arm.quaternion.clone().invert()));
}
// 竿やたも網を両手で持たせる。s は振り出す側（1 が本人の左）、el は上げる角度、最後の 4 つは元の位置と先の手までの長さ
const YAW = 0.96;
function hold(n, stick, s, el, [x, y, z, far] = [-3, 2.5, 5, 8.5]) {
  const c = Math.cos(el), d = V(s * Math.sin(YAW) * c, Math.sin(el), Math.cos(YAW) * c), at = V(x * s, y, z); stick.position.copy(at); stick.rotation.set(Math.PI / 2 - el, s * YAW, 0, "YXZ");
  reach(n, -s, at.clone().addScaledVector(d, 1.5)); reach(n, s, at.clone().addScaledVector(d, far));
}
// 桟橋の縁に腰掛け、足を垂らす
function sit(n, t) { n.hips.position.y = 2; n.torso.rotation.x = 0.06; for (const [k, s] of [["L", 1], ["R", -1]]) { n["leg" + k].rotation.set(-1.5, 0, s * 0.1); n["shin" + k].rotation.set(1.45 + Math.sin(t * 1.4 + s) * 0.16, 0, 0); n["flap" + k].rotation.x = 1.45; } n.skirt.rotation.x = -1.2; }
// 桟橋の人。stick は手に持つ棒。bite があれば、12 秒に 1 回、魚が掛かって上がる
function angler(g, put, S, spec, { x, z, ry, s, look, seat, netting, bite }, seed) {
  const a = build(spec), n = a.nodes, stick = solidify(netting ? net() : rod(11)), turn = ry + s * YAW, home = V(x + Math.sin(turn) * 38, -7, z + Math.cos(turn) * 38 + 2), fl = solidify(bob()), rings = [4, 7, 10].map(r => solidify(ripple(r)));
  put(g, a.root, x, 0, z, ry); n.torso.add(stick); for (const k of ["earL", "earR", "lids", "tail", "skirt"]) n[k].children.forEach(m => (m.castShadow = false));
  if (!netting) { g.add(fl, ...rings); rings.forEach(r => r.children.forEach(m => (m.castShadow = false))); }
  // 口を原点にして、頭を上に吊る
  const prey = (bite ?? []).map(k => { const o = new THREE.Group(), b = new THREE.Group(), [w, h] = span(k); put(b, fish(k), w / 2, -h * 0.45, -0.5); b.rotation.z = -Math.PI / 2; o.add(b); g.add(o); return o; });
  return t => {
    const beat = (t + 7.3) % 12, u = bite ? beat : 0, fight = ease(u, 6, 6.4) - ease(u, 11, 11.7), up = ease(u, 7.4, 8.6), out = u > 7.4 && u < 11.6, talk = Math.max(0, Math.sin(t * 0.8 + seed * 3)) * Math.sin(t * 6);
    pose(a, "idle", t, seed); if (seat) sit(n, t + seed); if (bite) n.torso.rotation.x = -0.14 * fight; n.head.rotation.set((bite ? 0.1 - fight * 0.12 : 0.05) + talk * 0.04, look + talk * 0.03, 0);
    if (netting) { const k = ease(beat, 8, 9) - ease(beat, 11.7, 12); a.root.rotation.y = ry + 0.9 * (1 - k); n.head.rotation.y = look - 0.4 * (1 - k); return hold(n, stick, s, -0.42, [-2, 6, 4.2, 5]); }
    hold(n, stick, s, 0.6 + fight * 0.28);
    a.root.updateWorldMatrix(true, true); const p = stick.localToWorld(V(0, 11, 0)), d = stick.localToWorld(V(0, 12, 0)).sub(p), droop = 2 + Math.sin(t * 1.7 + seed) * 0.4 + fight * (out ? 8 : 13 + Math.sin(t * 17) * 1.5);
    const pole = Array.from({ length: 8 }, (_, i) => { const k = i / 7; return p.clone().addScaledVector(d, 31 * (k - 0.1 * fight * k ** 3)).addScaledVector(DOWN, droop * k * k); }), tip = pole[7];
    const nib = u > 5 && u < 6 ? Math.abs(Math.sin((u - 5) * 9.4)) * 3 : 0, hook = home.clone(); hook.y += Math.sin(t * 1.9 + seed * 2) * 0.7 - nib; if (fight > 0) { hook.x += Math.sin(t * 9) * 5 * fight * (1 - up); hook.y -= 3 * fight * (1 - up); }
    if (out) hook.lerp(tip.clone().addScaledVector(DOWN, 5 + ease(u, 11, 11.6) * 8), up); fl.position.copy(hook); fl.visible = !(u > 6.2 && u < 11.6);
    S.line(pole, 1.1, i => (i === 7 ? "cream:2.5" : i % 2 ? "timber:1.75" : "red:2")); const end = fl.visible ? hook.clone().add(V(0, 6, 0)) : hook, sag = fl.visible ? 2.5 : 0; S.line(Array.from({ length: 9 }, (_, i) => tip.clone().lerp(end, i / 8).addScaledVector(DOWN, sag * 4 * (i / 8) * (1 - i / 8))), 0.5, () => "cream:3");
    const w = Math.floor(fight > 0 && !out ? t * 6 : t * 1.3 + seed * 1.7) % (fight > 0 && !out ? 3 : 5); rings.forEach((r, i) => { r.visible = i === w && !(u > 8 && u < 11.6); r.position.set(hook.x, -7, hook.z); if (out) r.position.copy(home); });
    prey.forEach((o, i) => { o.visible = out && i === Math.floor((t + 7.3) / 12) % prey.length; o.position.copy(hook); o.rotation.set(0, Math.sin(t * 2.1) * 0.25, Math.sin(t * 7) * 0.1 + Math.sin(t * 2.6) * 0.08); });
  };
}
// 桟橋。床の高さは y = 0。縁の板と杭は、町の桟橋（world.js の edges）と同じ作り
function jetty() {
  const g = new Grid(-93, -12, -23, 84, 26, 24); g.box(-92, -1, -18, 81, -1, 17, (x, _, z) => paint.f(x + 460, z + 100) ?? "timber:0.25").box(-92, -3, -17, 80, -2, 16, x => (mod(x, 23) < 3 ? "timber:0.75" : "timber:0.25"));
  const edge = (x0, z0, x1, z1) => g.box(x0, -4, z0, x1, 0, z1, (_, y) => `timber:${y === 0 ? 2.25 : 1.25}`); edge(-92, 18, 82, 18); edge(-92, -19, 82, -19); edge(82, -19, 82, 18);
  for (let x = -84; x < 82; x += 23) for (const z of [16, -20]) g.box(x, -12, z, x + 4, 2, z + 4, (_, y) => `timber:${y === 2 ? 2 : y < -4 ? 0.25 : 1}`);
  paste(g, pail(true), -57, 0, 4); paste(g, chest(), 6, 0, -9); paste(g, bait(), 8, 0, 9);
  return lamplet(g, 17, 0, -9); // 夜釣りの灯り
}

// 時刻の印。朝・昼・夕・夜を、日と月の形で見せる
const MARK = { 朝: ["rose:3", ".....", "..g..", ".ggg.", "ggggg", "sssss"], 昼: ["sea:3", "g.g.g", ".ggg.", "ggggg", ".ggg.", "g.g.g"], 夕: ["hide:1.5", ".....", ".rrr.", "rrrrr", "nnnnn", "nnnnn"], 夜: ["navy:1.5", ".ccc.", "cc...", "c....", "cc...", ".ccc."] };
const INK = { g: "gold:2.25", s: "sea:1.5", r: "red:3", n: "navy:2.5", c: "cream:3" };
const mark = (g, time, x, y, z) => { const [bg, ...rows] = MARK[time]; g.box(x, y, z, x + 6, y + 6, z, bg); rows.forEach((r, j) => [...r].forEach((c, i) => INK[c] && g.set(x + 1 + i, y + 5 - j, z, INK[c]))); };
// 魚を見せる氷の台。季節ごとに 1 列、奥から時刻の順に 3 段。段の手前の横木に、名札と時刻の印を付ける
const TIER = [0, 1, 2].map(k => ({ y: 5 + k * 12, z: 27 - k * 19 })), COL = c => -46 + c * 31;
function stand() {
  const g = new Grid(-67, 0, -36, 66, 66, 30); g.box(-62, 0, 26, 62, 4, 27, (x, y) => (y === 4 ? "timber:0.75" : planks(x + 80, y))).box(-62, 0, -31, 62, 46, -30, (x, y) => (y === 46 ? "timber:2.25" : planks(x + 80, y)));
  TIER.forEach(({ y, z }) => {
    g.box(-62, y, z - 1, 62, y + 6, z, (_, b) => `timber:${b === y + 6 ? 2.5 : b === y ? 0.75 : 1.75}`);
    for (let d = 0; d < 17; d++) { const w = z - 2 - d, h = y + 3 + (d >> 1); g.box(-61, y, w, 61, h - 1, w, "mist:1.75"); for (let c = 0; c < 5; c++) { const x = -62 + c * 31, end = c % 4 === 0; g.box(x, end ? 0 : y, w, x + 1, h + 2, w, (_, b) => `timber:${b === h + 2 ? 2.25 : 1.25}`); } }
  });
  for (const x of [-65, 61]) g.box(x, 0, -34, x + 3, 62, -31, (_, y) => `timber:${mod(y, 20) < 2 ? 0.75 : 1.5}`).box(x + 1, 57, -33, x + 2, 58, -26, iron) && lamplet(g, x - 1, 47, -29); g.box(-67, 59, -34, 66, 62, -31, (_, y) => `timber:${y === 62 ? 2.5 : 1.5}`);
  Object.values(SEASON).forEach((c, i) => g.box(COL(i) - 8, 47, -31, COL(i) + 7, 59, -29, (x, y) => (Math.min(x - COL(i) + 8, COL(i) + 7 - x, y - 47, 59 - y) < 2 ? `${c}:${y > 57 ? 2.5 : 1.75}` : "timber:1"))); return g;
}
// 傾けた氷の面。魚の下は平らに、升の縁にだけ砕けた氷を盛る
function ice(k) {
  const g = new Grid(-61, -3, -10, 61, 2, 9);
  for (let x = -61; x < 62; x++) for (let z = -9; z < 9; z++) { const n = hash(x >> 2, z >> 2, 5 + k), rim = Math.abs(mod(x + 62, 31) - 15.5) > 11 || Math.abs(z + 0.5) > 7; g.box(x, -2, z, x, -1, z, `mist:${n > 0.75 ? 2.25 : n > 0.25 ? 2 : 1.75}`); if (rim && hash(x >> 1, z >> 1, 9 + k) > 0.55) g.set(x, 0, z, hash(x >> 1, z >> 1, 3) > 0.5 ? "mist:3" : "lime:3"); }
  return solidify(g);
}
function catches(g, put) {
  const base = stand(), out = new THREE.Group(); put(g, out, -12, 0, 0);
  // 魚は氷の面に寝かせ、背を奥へ向ける。v は奥への寄せ
  const beds = TIER.map(({ y, z }, k) => { const o = new THREE.Group(); o.add(ice(k)); o.position.set(0, y + 8.5, z - 10.5); o.rotation.x = Math.atan(0.5); out.add(o); return o; });
  const lay = (kind, c, k, v = 0) => { const o = new THREE.Group(); put(o, fish(kind), 0, -span(kind)[1] / 2, v === -1 ? -0.5 : 0.5); o.rotation.x = -Math.PI / 2; o.position.set(COL(c), 0, -v); beds[k].add(o); };
  Object.keys(SEASON).forEach((s, c) => {
    text(out, [s], 12, 9, COL(c), 53.5, -27.9, 96); Object.keys(FISH).filter(k => FISH[k].season === s && !FISH[k].rare).forEach((kind, i) => { const { y, z } = TIER[2 - i], x = COL(c); mark(base, FISH[kind].time, x + 6, y, z + 1); base.box(x - 13, y, z + 1, x + 3, y + 6, z + 1, "timber:2.5"); text(out, [FISH[kind].name], 15, 5, x - 4.5, y + 3.5, z + 2.15, 52); for (const v of { sanma: [4.5, -4.5], tako: [-1] }[kind] ?? [0]) lay(kind, c, 2 - i, v); });
  });
  out.add(solidify(base)); for (const x of [-63.5, 62.5]) g.lamps.push([x - 12, 51, -26, 0]);
  // めずらしい 1 匹は、氷を張った桶に分ける
  const tub = new Grid(-16, 0, -16, 16, 20, 16); for (let y = 0; y < 15; y++) for (let x = -14; x < 14; x++) for (let z = -14; z < 14; z++) { const d = Math.hypot(x + 0.5, z + 0.5), hoop = y === 3 || y === 11; if (d < 13 + (hoop ? 1 : 0)) d > 11 ? tub.set(x, y, z, hoop && d > 12 ? "slate:1.5" : y === 14 ? "timber:2.5" : `timber:${mod(Math.floor((Math.atan2(z, x) * 14) / Math.PI), 2) ? 1.5 : 1.85}`) : y > 9 && y < 13 + (hash(x >> 1, z >> 1, 3) > 0.6 ? 1 : 0) && tub.set(x, y, z, hash(x >> 1, z >> 1, 4) > 0.6 ? "lime:3" : "mist:2.75"); }
  mark(tub, "夜", 7, 4, 13); tub.box(-13, 4, 13, 5, 10, 13, "timber:2.5"); const o = put(g, solidify(tub), 74, 0, 6), f = put(o, fish("ankou"), 0, 13, 0); text(o, [FISH.ankou.name], 17, 5, -3.5, 7.5, 14.15, 46); f.rotation.set(-0.3, 0.2, 0); f.add(halos([[-6.5, 12.5, 0, -40]], { size: 30, pool: 1 }));
}

// 道具小屋の軒先。竿の掛け台、干した網、台の上の道具箱と餌の箱
function hut() {
  const b = { x0: -56, x1: 55, z0: -36, z1: -10 }, g = new Grid(-62, 0, -42, 61, 68, 34), roof = z => 46 + Math.floor((12 - z) / 3), t = tileOf("red", 4); walls(g, b, 0, 50, { mat: "timber", paint: planks, plinth: 7, quoin: false, seed: 6 });
  for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) if (x === b.x0 || x === b.x1 || z === b.z0 || z === b.z1) g.box(x, 51, z, x, roof(z) - 1, z, (_, y) => planks(x === b.x0 || x === b.x1 ? z + 90 : x + 90, y));
  for (let z = 12; z > -41; z--) for (let x = -61; x < 61; x++) g.set(x, roof(z) - 1, z, mod(x, 11) < 2 ? "timber:1.75" : "timber:0.75").set(x, roof(z), z, t(x + 500, (12 - z) / 3 | 0));
  g.box(-61, 46, 13, 60, 47, 13, x => t(x + 500, 0)); for (const x of [-56, 52]) g.box(x, 0, 6, x + 3, 43, 9, (_, y) => `timber:${y < 3 ? 0.5 : 1.5}`); g.box(-59, 43, 6, 58, 45, 9, (_, y) => `timber:${y === 45 ? 2 : 1.25}`); door(side(g, b, "S"), -38, { w: 20, h: 36, steps: 1 });
  for (const y of [7, 33]) g.box(-20, y, -9, 9, y + 1, -4, (_, a) => `timber:${a === y + 1 ? 2.5 : 1.25}`); ["red", "sea", "green", "gold"].forEach((c, i) => paste(g, rod(41 - (i % 2) * 4, c), -16 + i * 7, 9, -6));
  lamplet(g, -22, 31, 5).box(-20, 41, 7, -19, 42, 8, "rope:1");
  // 干した網。上の縁に浮き、裾は波打たせる
  for (let x = 15; x < 49; x++) { const low = 13 + Math.round(Math.sin(x / 5) * 2); for (let y = low; y < 35; y++) if (mod(x + y, 7) === 0 || mod(x - y, 7) === 0 || y === low) g.set(x, y, -6, "cream:3"); g.set(x, 35, -6, "rope:1.5"); if (mod(x, 8) < 3) g.box(x, 34, -6, x, 36, -4, mod(x, 16) < 8 ? "red:2.5" : "hide:2.5"); }
  for (const x of [11, 47]) for (const z of [1, 13]) g.box(x, 0, z, x + 1, 8, z + 1, "timber:1"); g.box(9, 9, -1, 50, 10, 16, (x, y, z) => (y === 9 ? "timber:1" : `timber:${mod(z, 6) === 0 ? 1.25 : q(2 + (hash(z / 6 | 0, x >> 4) - 0.5) * 0.5)}`)); paste(g, chest(), 20, 11, 8); paste(g, bait(), 38, 11, 9);
  paste(g, pail(true), -6, 0, 20); return paste(g, pail(false), -24, 0, 12);
}

export const yards = ({ yard, post, rows, put }) => ({
  pier: ["桟橋の釣り", () => yard(Array(9).fill("kwwwwwwwww"), g => {
    const S = strings(60), [deckhand, navigator, smith, merchant] = CAST; g.add(S); put(g, solidify(jetty())); post(g, -72, -8); g.lamps.push([19.5, 4, -6.5, 0]);
    const boat = put(g, solidify(Port.boat(2)), -40, -11, -62, 1.45); put(g, solidify(Port.pole("sea")), 4, -30, -64);
    // 左の 2 人は腰掛けて話し、右の 2 人は掛かった魚を取り込む
    const folk = [[deckhand, { x: -38, z: 16, ry: -0.1, s: -1, look: 0.75, seat: true }], [navigator, { x: -10, z: 16, ry: 0.05, s: 1, look: -0.7, seat: true }], [smith, { x: 31, z: 8, ry: -0.15, s: 1, look: 0.55, bite: ["madai", "aji", "kawahagi"] }], [merchant, { x: 72, z: 4, ry: 0.05, s: -1, look: -0.6, netting: true }]].map(([c, o], i) => angler(g, put, S, c, o, i));
    g.ticks.push(t => { S.begin(); folk.forEach(f => f(t)); S.end(); boat.position.y = -11 + Math.sin(t * 0.8) * 0.8; boat.rotation.z = Math.sin(t * 0.7) * 0.03; });
  }, { wide: 188, tall: 104, ty: 13, el: 0.36 })],
  catches: ["魚", () => yard(rows("k", 9, 5), g => catches(g, put), { wide: 186, tall: 92, ty: 26, el: 0.5, people: [[84, -22, -0.6]] })],
  tackle: ["釣りの道具", () => yard([...rows("k", 7, 4), ...rows("w", 7, 1)], g => {
    put(g, solidify(hut())); g.lamps.push([-19.5, 34, 7.5, 0]); const a = put(g, solidify(rod(42, "plum")), -63, 0, 13), b = put(g, solidify(net(26)), 62, 0, 13), cat = put(g, pet("cat", ["hide", "cream"]), 11, 0, 24, -1.2); a.rotation.z = -0.16; b.rotation.z = 0.15; g.ticks.push(t => cat.tick(t));
  }, { wide: 146, tall: 84, ty: 27, el: 0.32, people: [[-42, 22, 0.5]] })],
  prints: ["魚拓と図鑑", () => { const hide = []; return yard(rows("f", 10, 4), g => {
    // 左は自分の部屋、右は図書館。壁の色を変え、柱で分ける
    const w = new THREE.Group(), s = new Grid(-115, 0, -7, 114, 98, 2), a = plaster("ochre", 5), b = plaster("sage", 6); s.box(-115, 0, -7, 114, 98, 0, (x, y, z) => (z < 0 ? "lime:1" : y > 94 ? "timber:1.5" : y < 20 ? planks(x + 200, y) : y < 22 ? (x < -12 ? "timber:2.25" : "gold:1.75") : (x < -12 ? a : b)(x + 200, y + 40))).box(-15, 0, 1, -10, 96, 2, (x, y) => `timber:${x === -10 ? 0.75 : mod(y, 24) < 2 ? 1 : 1.75}`); w.add(solidify(s)); put(g, w, 0, 0, -38); hide.push({ o: w, n: [0, 1] });
    for (const [k, x, y] of [["madai", -90, 61], ["tako", -44, 60], ["sanma", -88, 25], ["hirame", -41, 25]]) put(w, print(k), x, y, 1); put(w, album(), -5, 0, 1); text(w, ["魚の図鑑"], 32, 8, 52, 87, 1.2, 66, { bg: "#5c3e31", ink: "#f2c14e" });
    put(g, solidify(stool()), 72, 0, 2, 0.3); put(w, solidify(wallLamp()), -12, 40, 3); g.lamps.push([-12, 46, -30, 0]); const p = new THREE.PointLight(color("glow:0.5"), 0, 330, 1.1); p.position.set(-8, 56, 14); p.userData.time = l => { p.intensity = 12 + l.lamp * 150; }; g.add(p);
  }, { wide: 218, tall: 118, ty: 44, el: 0.24, people: [[-68, 24, 2.8], [-16, 26, 2.6]], walls: hide }); }],
});
