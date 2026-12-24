// 役目のある人。売り買い・ギルドの受付・案内の 3 人だけを置く（WORLD_CONCEPT.md の「NPC は、進めるのに要る役目のものだけを最低限置く」）。
// 体は住人と同じ部品で組み、選べる一覧にない衣装とかぶり物を着せる。持ち物は手に付け、待機の動き（motion.js）のあとで腕と頭だけを上書きする。
import * as THREE from "three";
import { Vox, cloth } from "./vox.js";
import { Grid, solidify } from "./grid.js";
import { mod, planks, plaster } from "./kit.js";
import { build } from "./rig.js";
import { pose } from "./motion.js";
import { wall } from "./rooms.js";
import { label } from "./extras.js";
import { sign } from "./pieces.js";
import { barrel, bollard, place } from "./stage.js";
import * as F from "./furniture.js";
import * as Port from "./harbor.js";

const LR = ["L", "R"], S = Math.sin;

// 役目の印。左肩から前と後ろへ垂らす金の肩帯と、羅針の胸章。金は「人が触るところ」の色（DIRECTION.md の 1）なので、話しかけられる相手の印に使う。
// 3 人とも同じ形で、前・後ろ・上のどこから見ても見える。衣装は、左の前と後ろをこの帯のために空けておく
function stole(t) {
  const silk = (x, y) => `gold:${mod(y, 5) === 2 ? 1 : 2}`;
  t.box(5, 11, -5, 7, 12, 5, silk);
  for (const z of [4, 5, -4, -5]) {
    for (const [y, x] of [[10, 5], [9, 4], [8, 2]]) t.box(x, y, z, x + 2, y, z, silk);
    t.box(1, -4, z, 3, 7, z, silk);
    if (Math.abs(z) === 5) t.set(2, -5, z, "gold:1").box(1, -6, z, 1, -5, z, "cream:3").box(3, -6, z, 3, -5, z, "cream:3");
  }
  t.box(0, 4, 5, 4, 8, 5, "red:1").paint("front", 0, 8, 6, ["grgrg", "rgggr", "ggcgg", "rgggr", "grgrg"], { r: "red:1", g: "gold:2", c: "cream:3" });
}

// 脚と靴。toe はつま先の長さ。長い靴は先を細くする
function legs(p, hose, shoe, toe = 2) {
  for (const s of LR) {
    const b = p["shin" + s], c = o => cloth(hose, -10, 5, { hi: 2, base: 1, lo: 1, seed: o });
    p["leg" + s].box(-2, -6, -2, 1, -1, 1, c(0)); b.box(-2, -6, -2, 1, -1, 1, c(3)).box(-2, -6, -2, 1, -4, 1, (x, y) => (y === -6 ? "dark:0" : `${shoe}:1`));
    for (let i = 0; i < toe; i++) { const w = i > 3 ? 1 : 0; b.box(-2 + w, -6, 2 + i, 1 - w, i < 3 ? -5 : -6, 2 + i, (x, y) => (y === -6 && i < 3 ? "dark:0" : `${shoe}:2`)); }
  }
  p.torso.box(-4, 0, -2, 3, 1, 2, `${hose}:1`);
}
// 長い裾の 1 段。四隅を落とした四角の縁だけを塗る。色の関数の 4 つ目は、縁に沿った位置
const ring = (g, y, a, b, c) => g.box(-a, y, -b, a - 1, y, b - 1, (x, _, z) => {
  const i = a - Math.abs(x + 0.5), j = b - Math.abs(z + 0.5);
  return i + j < 2.5 || (Math.min(i, j) > 1 && i + j > 3.5) ? null : c(x, y, z, i < j ? z : x);
});

const WEAR = {
  // 売り買い: 毛の襟の長衣、ひじまでの広い袖と赤い内着、太い帯と金入れ。裾まで広がる、横に大きい輪郭
  trader(p) {
    legs(p, "dark", "leather", 7);
    const t = p.torso, g = (p.hips = new Vox()), fur = (x, y, z) => `cream:${mod((x >> 1) + (z >> 1) + y, 3) === 0 ? 2 : 3}`, velvet = (a, b, seed) => cloth("plum", a, b, { hi: 2, base: 1, lo: 0, seed });
    const open = (x, z, front) => z === front && (x === -2 || x === -1);
    t.box(-4, 2, -2, 3, 9, 2, "red:1").box(-2, 0, 3, -1, 9, 3, (x, y) => `red:${y % 4 === 1 ? 2 : 1}`).shell(-5, 0, -3, 4, 9, 3, (x, y, z) => (open(x, z, 3) ? null : velvet(0, 9, 1)(x, y, z)));
    t.box(-3, 0, 4, -3, 8, 4, fur).box(0, 0, 4, 0, 8, 4, fur).shell(-6, 8, -4, 5, 9, 4, (x, y, z) => (open(x, z, 4) ? null : fur(x, y, z)));
    t.shell(-6, 1, -4, 5, 2, 4, (x, y) => `leather:${y === 2 ? 2 : 1}`).box(-3, 1, 5, -1, 2, 5, "steel:2").set(-2, 1, 5, "leather:0");
    // ひだは、下に暗い布を 1 枚入れて、溝を 1 マス彫って出す
    for (let y = 0; y > -10; y--) {
      const a = y > -2 ? 6 : y > -6 ? 7 : 8, b = y > -7 ? 5 : 6;
      ring(g, y, a - 1, b - 1, () => "plum:0");
      ring(g, y, a, b, (x, _, z, u) => (open(x, z, b - 1) || (y < -2 - mod(u >> 2, 2) * 2 && mod(u, 4) === 0) ? null : velvet(-10, 0, 4)(x, y, z)));
      g.box(-2, y, b - 2, -1, y, b - 2, `red:${y % 4 ? 1 : 2}`).box(-3, y, b, -3, y, b, fur).box(0, y, b, 0, y, b, fur);
    }
    ring(g, -9, 9, 7, (x, y, z, u) => (mod(u, 5) < 2 && !open(x, z, 6) ? "cream:3" : null));
    for (const y of [-10, -11]) ring(g, y, 9, 7, (x, _, z, u) => (open(x, z, 6) ? null : `cream:${y < -10 ? (mod(u, 4) ? 2 : 1) : 3}`));
    // 右腰の金入れ。口をひもで絞る
    g.box(-11, -5, -2, -8, -3, 1, (x, y) => `hide:${y === -5 ? 0 : 1}`).box(-10, -6, -1, -8, -6, 0, "hide:0").box(-10, -2, -1, -8, -2, 0, "rope:1").box(-11, -1, -2, -8, -1, 1, "hide:2").box(-9, 0, -1, -7, 1, 0, "leather:2");
    for (const s of LR) {
      p["arm" + s].shell(-3, -2, -3, 1, 0, 2, velvet(-4, 1, 5)).box(-3, 1, -3, 1, 1, 2, fur).shell(-4, -4, -4, 2, -2, 3, (x, y) => (y === -4 ? "cream:3" : `plum:${y === -2 ? 2 : 1}`));
      p["fore" + s].shell(-3, -3, -3, 1, 0, 2, (x, y) => (y === -3 ? "cream:2" : "red:1"));
    }
    stole(t);
  },
  // 受付: 白い襟の細い長衣、書く手だけの袖覆い、工房の色 c の前垂れ、腰の鍵束と墨つぼ。縦に細い輪郭
  clerk(p, c) {
    legs(p, "dark", "dark");
    const t = p.torso, g = (p.hips = new Vox()), robe = (a, b, seed) => cloth("bronze", a, b, { hi: 2, base: 1, lo: 0, seed });
    t.box(-4, 2, -2, 3, 9, 2, "cream:2").shell(-5, 0, -3, 4, 9, 3, robe(-2, 9, 1));
    t.box(-2, 1, 4, -2, 6, 4, "bronze:2"); for (const y of [6, 4]) t.set(-4, y, 4, "steel:2");
    // 襟は先を 2 枚に割る
    t.shell(-6, 9, -4, 5, 9, 4, "cream:3").paint("front", -5, 8, 4, ["cccccccccc", ".dcc..ccd.", "..d....d.."], { c: "cream:3", d: "cream:2" }).box(-5, 8, -4, 4, 8, -4, "cream:2");
    t.shell(-6, 1, -4, 5, 2, 4, (x, y) => `dark:${y === 2 ? 2 : 1}`).box(-1, 1, 5, 0, 2, 5, "steel:2");
    // 脇に切れ込みのある裾
    for (let y = 0; y > -10; y--) { const f = y > -5 ? 0 : 1; g.shell(-5 - f, y, -4 - f, 4 + f, y, 3 + f, (x, _, z) => (y < -3 && (x < -4 || x > 3) && (z === 0 || z === -1) ? null : y === -9 ? "cream:2" : robe(-9, 0, 2)(x, y, z))); }
    // 前垂れ。下の 2 本線まで、裾に沿わせる
    for (let y = 0; y > -9; y--) g.box(-5, y, y > -5 ? 4 : 5, -1, y, y > -5 ? 4 : 5, x => (x === -5 || x === -1 || y === -8 || y === -6 ? "cream:3" : `${c}:${y > -2 ? 1 : 2}`));
    // 右腰の鍵束と、栓をした墨つぼ
    g.box(-6, -1, 1, -6, 1, 3, "steel:1").del(-6, 0, 2).box(-6, -4, 1, -6, -2, 1, "steel:2").box(-6, -3, 3, -6, -2, 3, "steel:2").set(-6, -4, 2, "steel:2");
    g.box(-8, -4, -4, -6, -1, -2, (x, y) => (y === -2 ? "cream:2" : "dark:1")).set(-7, 0, -3, "leather:2");
    for (const s of LR) p["arm" + s].shell(-3, -4, -3, 1, 0, 2, robe(-6, 1, 3)).box(-3, 1, -3, 1, 1, 2, "bronze:2");
    p.foreL.shell(-3, -3, -3, 1, 0, 2, (x, y) => (y === -3 ? "cream:3" : "bronze:1"));
    p.foreR.shell(-3, -3, -3, 1, 0, 2, (x, y) => (y === 0 ? `${c}:2` : `dark:${mod(x, 3) ? 2 : 1}`)).shell(-3, -4, -3, 1, -4, 2, "cream:3");
    stole(t);
  },
  // 案内: 案内所の壁や旗と同じ海の色の短い外套、膨らんだ短いズボン、縞の長靴下、道を指す手だけの白い手袋
  guide(p) {
    legs(p, "sea", "hide");
    const t = p.torso, g = (p.hips = new Vox()), wool = cloth("sea", 5, 9, { hi: 3, base: 2, lo: 2, seed: 2 });
    for (const s of LR) {
      const [a, z] = s === "L" ? [-2, 2] : [-3, 1]; // 内側は膨らませない
      p["leg" + s].shell(a, -5, -3, z, -1, 2, (x, y) => (y === -5 ? "sea:1" : mod(x, 3) === 0 ? "sea:1" : `cream:${y > -3 ? 3 : 2}`));
      p["shin" + s].box(-2, -3, -2, 1, -1, 1, (x, y) => (y === -2 ? "sea:2" : "cream:3")).shell(a, -4, -3, z, -4, 2, "hide:2");
    }
    t.box(-4, 0, -2, 3, 9, 2, "cream:2").shell(-5, 0, -3, 4, 9, 3, cloth("cream", 0, 9));
    // 赤い腰布。結び目は右へずらす
    t.shell(-6, 0, -4, 5, 2, 4, (x, y) => `red:${y === 1 ? 1 : 2}`).box(-5, 0, 5, -3, 2, 5, "red:3"); g.box(-5, -5, 4, -5, -1, 4, "red:2").box(-3, -4, 4, -3, -1, 4, "red:1").set(-5, -6, 4, "cream:3").set(-3, -5, 4, "cream:3");
    // 外套は胸の前で合わせ、下へ開く。後ろは、しっぽが出る高さで切る
    for (let y = 9; y > 4; y--) t.shell(-6, y, -4, 5, y, 4, (x, _, z) => { const d = Math.abs(x + 0.5) - (9 - y) * 0.7; return z === 4 && d < 0 ? null : y === 5 || (z === 4 && d < 1) ? "cream:3" : wool(x, y, z); });
    p.armR.shell(-4, -2, -4, 2, 0, 3, (x, y) => (y === -2 ? "cream:3" : "sea:2")).box(-4, 1, -4, 2, 1, 3, "sea:3");
    p.armL.shell(-3, -2, -3, 1, 0, 2, (x, y) => (y === -2 ? "cream:3" : "sea:2")).box(-3, 1, -3, 1, 1, 2, "sea:3");
    for (const s of LR) { p["arm" + s].shell(-3, -4, -3, 1, -3, 2, "cream:2"); p["fore" + s].shell(-3, -2, -3, 1, 0, 2, (x, y) => `cream:${y === -2 ? 2 : 3}`); }
    p.foreL.box(-2, -6, -2, 0, -3, 1, "cream:3").shell(-3, -3, -3, 1, -3, 2, "red:2").box(-1, -8, 0, -1, -7, 0, "cream:3");
    stole(t);
  },
};

const COVER = {
  // 詰め物の輪に布を巻いた帽子。余りの布は、輪の上を越えて右後ろへ垂らす
  trader(h) {
    [8, 9, 9, 8].forEach((r, k) => h.box(-r, 8 + k, 1 - r, r - 1, 8 + k, r - 1, (x, y, z) => {
      if (r - Math.abs(x + 0.5) + r - 0.5 - Math.abs(z) < 3.5 || (k < 2 && h.get(x, y, z))) return null;
      const w = (Math.atan2(z, x + 0.5) * 5) / Math.PI + k * 0.35; return mod(w, 1) < 0.2 ? "cream:2" : `plum:${mod(Math.floor(w), 2) ? 1 : 2}`;
    }));
    h.box(-5, 12, -4, 4, 12, 4, "plum:2").box(-3, 13, -3, 2, 13, 2, "plum:3").box(-10, 12, -6, -4, 13, -2, "plum:2");
    h.box(-11, 1, -6, -10, 12, -3, (x, y, z) => (y < 3 ? (y === 1 && z & 1 ? null : "cream:2") : `plum:${z === -5 ? 1 : 2}`)).box(-1, -1, 4, 0, 0, 5, "hair:1");
  },
  // 受付の係の、小さな筒形の帽子。帯は工房の色で、少し右へずらして載せる。丸眼鏡を掛け、替えの羽根ペンを右の耳に挟む
  clerk(h, c) {
    h.box(-5, 9, -3, 2, 13, 3, (x, y, z) => (Math.abs(x + 1.5) + Math.abs(z) > 5.5 ? null : y < 11 ? `${c}:${y === 10 ? 2 : 1}` : `bronze:${y === 13 ? 3 : mod(x + z, 4) === 0 ? 1 : 2}`)).box(-2, 14, 0, -1, 14, 0, "steel:2");
    for (const x of [-4, 0]) h.box(x + 1, 5, 5, x + 2, 5, 5, "steel:2").box(x + 1, 2, 5, x + 2, 2, 5, "steel:2").box(x, 3, 5, x, 4, 5, "steel:2").box(x + 3, 3, 5, x + 3, 4, 5, "steel:2");
    h.set(-6, 4, 4, "steel:1").set(5, 4, 4, "steel:1");
    h.box(-7, 6, -1, -6, 6, 3, "cream:2").set(-7, 6, 4, "dark:1").box(-7, 6, -8, -7, 8, -2, (x, y, z) => (y === 8 && (z === -2 || z === -8) ? null : `cream:${y === 6 ? 2 : 3}`));
  },
  // 右へ傾けた柔らかい帽子。左の縁から長い羽根を立て、後ろへなびかせる
  guide(h) {
    const felt = (x, y, z) => `sea:${mod(x + z, 6) === 0 ? 1 : 2}`;
    h.shell(-6, 8, -5, 5, 9, 5, (x, y) => `cream:${y === 9 ? 3 : 2}`).box(-7, 10, -6, 6, 11, 6, (x, y, z) => (Math.abs(x + 0.5) + Math.abs(z) > 11 ? null : felt(x, y, z))).box(-5, 12, -5, 4, 12, 5, (x, y, z) => (Math.abs(x + 0.5) + Math.abs(z) > 8 ? null : "sea:3"));
    h.box(-10, 9, -4, -7, 11, 3, (x, y, z) => (x === -10 && (y === 11 || z === -4 || z === 3) ? null : `sea:${y === 9 ? 1 : 2}`)).box(-1, 13, -1, 0, 13, 0, "cream:3");
    for (let i = 0; i < 13; i++) { const y = 10 + Math.round(6 * S(i * 0.175)), x = 6 + (i >> 3); h.box(x, y, 3 - i, x + 1, y + (i > 1 && i < 11 ? 2 : 1), 3 - i, (_, v) => (i > 10 ? "cream:3" : `red:${v === y ? 1 : 2}`)); }
  },
};

// 手のひらを、胴から見た点へ運ぶ。上腕とひじの角度を、2 本の棒の長さから決める。pole はひじを出す向き
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = 4, LOW = 5, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), E = new THREE.Euler();
function reach(n, s, [x, y, z], pole = [0.6, -1, -0.5]) {
  const k = s === "L" ? 1 : -1, d = V(x - 6 * k, y - 9, z), D = Math.max(1.6, Math.min(UP + LOW - 0.02, d.length())), w = V(pole[0] * k, pole[1], pole[2]); d.normalize();
  const a = (UP * UP + D * D - LOW * LOW) / (2 * UP * D), e = (UP * UP + LOW * LOW - D * D) / (2 * UP * LOW);
  w.addScaledVector(d, -w.dot(d)).normalize();
  const v = d.clone().multiplyScalar(-a).addScaledVector(w, -Math.sqrt(1 - a * a)), f = d.clone().addScaledVector(v, -d.dot(v)).normalize();
  n["arm" + s].quaternion.setFromRotationMatrix(M.makeBasis(v.clone().cross(f), v, f)); n["fore" + s].rotation.set(Math.acos(e) - Math.PI, 0, 0);
}
// 物を手のひらに付ける。返した関数は、腕の角度を打ち消して、物を体から見た向きにそろえる
function grip(n, s, o) {
  const g = new THREE.Group(); g.position.set(s === "L" ? -0.5 : 0.5, -LOW, 0); g.add(o); n["fore" + s].add(g);
  return (x = 0, y = 0, z = 0) => g.quaternion.copy(Q.copy(n["arm" + s].quaternion).multiply(n["fore" + s].quaternion).invert()).multiply(R.setFromEuler(E.set(x, y, z)));
}
const part = (g, x = 0, y = 0, z = 0, to = new THREE.Group()) => { const o = solidify(g); o.position.set(x, y, z); to.add(o); return to; };
// every 秒の輪の a 秒から b 秒のあいだだけ 1 になる。出入りはなめらかに
const ease = v => { const c = Math.max(0, Math.min(1, v)); return c * c * (3 - 2 * c); }, during = (t, every, a, b, soft = 0.45) => { const k = mod(t, every); return ease((k - a) / soft) * ease((b - k) / soft); };
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), look = (n, k, ...to) => { const r = n.head.rotation; r.set(...mix([r.x, r.y, r.z], to, k)); };

// 持ち物と、役目の仕草
const CARRY = {
  // 右手の天秤で受け取った通貨を量り、つり合うとうなずく。そのあと、左手の値札の束を客へ見せる
  trader(n) {
    const hang = new THREE.Group(), beam = new THREE.Group(), pans = [-1, 1].map(s => {
      const g = new Grid(-3, -7, -3, 3, 0, 3), o = new THREE.Group(); for (const [y, w] of [[-1, 0], [-2, 1], [-3, 1], [-4, 2]]) g.set(-w, y, 0, "rope:1.5").set(w, y, 0, "rope:1.5");
      g.box(-2, -6, -2, 2, -5, 2, (x, y, z) => (Math.abs(x) + Math.abs(z) > 3 ? null : y === -6 ? "steel:1.25" : Math.max(Math.abs(x), Math.abs(z)) > 1 ? "steel:2.25" : s < 0 ? "gold:2" : "slate:1.5"));
      if (s < 0) g.box(-1, -4, 0, 0, -4, 1, "gold:2.25"); else g.box(0, -4, 0, 0, -3, 0, "slate:2");
      part(g, -0.5, 0, -0.5, o); o.position.set(s * 5, 0, 0); beam.add(o); return o;
    });
    const b = new Grid(-6, -2, -1, 6, 4, 1); b.box(-5, 0, 0, 5, 0, 0, x => `steel:${Math.abs(x) > 4 ? 2.5 : 2}`).box(-1, 1, 0, 1, 2, 0, (x, y) => (x === 0 && y === 1 ? null : "steel:1.5")).set(0, -1, 0, "red:2");
    part(b, -0.5, -0.5, -0.5, beam); beam.position.y = -3; hang.add(beam);
    const tags = new Grid(-4, -10, -2, 4, 2, 3); [["cream:2.75", -2, -7], ["rope:2.25", 0, -8], ["cream:2.25", 2, -6]].forEach(([c, x, y], i) => tags.box(x - 1, y, i - 1, x + 1, y + 4, i - 1, c).set(x, y + 4, i - 1, "red:2").box(x - 1, y + 1, i - 1, x, y + 1, i - 1, "leather:1.5")); tags.box(-1, -3, -1, 1, 0, 1, (x, y) => (y < -1 && x === 0 ? "red:1.5" : y > -2 ? "steel:1.25" : null));
    const weigh = grip(n, "R", hang), show = grip(n, "L", part(tags, -0.5, 0, -0.5));
    return t => {
      const w = 0.24 * during(t, 8, 0.7, 3.6, 0.3) + S(t * 6) * 0.03, up = during(t, 8, 4.6, 7.2);
      reach(n, "R", [-11.5, 13 + during(t, 8, 0.4, 3.8) * 0.6, 5.3]); weigh(0, -0.55, 0); beam.rotation.z = w; pans.forEach(p => { p.rotation.z = -w; });
      reach(n, "L", mix([11.5, 5, 4.6], [9, 10, 8], up)); show(0, 0, S(t * 2.2) * 0.05);
      look(n, 0.9, 0.04 + during(t, 8, 3.6, 4.5, 0.2) * 0.16, -0.32 * during(t, 8, 0.3, 3.8) + 0.2 * up, 0.03);
    };
  },
  // 台帳に書き込み、行が終わると顔を上げて客を見る
  clerk(n) {
    const book = new THREE.Group();
    // 開いた台帳。左右の板を別々に起こす。本人の右のページ（-x）は、半分まで書いてある
    for (const s of [1, -1]) {
      const g = new Grid(-8, -1, -6, 7, 3, 5), [a, b] = s > 0 ? [0, 6] : [-7, -1];
      g.box(a, 0, -4, b, 0, 4, (x, _, z) => (x === (s > 0 ? b : a) && Math.abs(z) === 4 ? "steel:2" : "hide:1.25")).box(s > 0 ? 0 : -6, 1, -3, s > 0 ? 5 : -1, 2, 3, (x, y, z) => { const d = Math.abs(x + 0.5); return y === 2 && mod(z, 2) === 0 && d > 1 && d < 5 && !(s < 0 && z < 0) ? "leather:1.75" : y === 2 ? "cream:3" : "cream:2"; });
      part(g, 0, 0, 0, book).children.at(-1).rotation.z = s * 0.16;
    }
    part(new Grid(-1, -5, -5, 0, 2, 6).box(-1, -1, -4, 0, -1, 4, "hide:0.75").box(-1, -4, 5, -1, 1, 5, "red:2"), 0, 0, 0, book); book.position.set(-3.6, 0.6, 5.5);
    const pen = new Grid(-2, -1, -1, 3, 12, 1).box(0, 0, 0, 0, 1, 0, "dark:0.5").box(0, 2, 0, 0, 10, 0, "cream:2").box(1, 5, 0, 1, 10, 0, "cream:3").box(2, 6, 0, 2, 9, 0, "cream:2.75").box(-1, 6, 0, -1, 9, 0, "cream:2.5");
    const lay = grip(n, "L", new THREE.Group().add(book)), write = grip(n, "R", part(pen, -0.5, -4.2, -0.5));
    return t => {
      const k = mod(t, 9), on = during(t, 9, 0, 5.4), line = Math.floor(k / 1.8), run = mod(k, 1.8) / 1.8;
      reach(n, "L", [4.6, 2.2, 5.8]); lay(-0.2, 0, 0);
      reach(n, "R", mix([-9, 9, 6], [-5.4 - run * 3, 9.4 + S(t * 21) * 0.15 - line * 0.08, 7.8 - line * 0.3], on)); write(0, 0, 0.95);
      look(n, 0.9, 0.02 + on * 0.2, -0.1 * on + 0.12 * during(t, 9, 5.6, 8.6), 0.03);
    };
  },
  // 小旗を振って迎え、左手で町の方を指す。右腰に、配る地図の筒を下げる
  guide(n) {
    const flag = part(new Grid(-1, -5, -1, 1, 18, 1).box(0, -4, 0, 0, 15, 0, (_, y) => `timber:${mod(y, 5) === 0 ? 1.25 : 2}`).box(-1, 16, -1, 1, 16, 1, "steel:1.5").set(0, 17, 0, "steel:2.5"), -0.5, 0, -0.5);
    // 布は 3 枚に分け、つなぎ目で波打たせる。印は胸章と同じ羅針
    let to = flag; const star = ["c.c.c", ".ccc.", "ccccc", ".ccc.", "c.c.c"], cloths = [0, 1, 2].map(i => {
      const o = part(new Grid(-5, -1, 0, 0, 9, 0).box(-5, 0, 0, -1, 8, 0, (x, y) => { const u = i * 5 - x - 1; return u > 10 && Math.abs(y - 4) < (u - 10) * 0.8 ? null : star[y - 2]?.[u - 3] === "c" ? "cream:3" : `sea:${y === 0 ? 1.5 : 2}`; }), 0, 0, -0.5);
      o.position.set(i ? -5 : -0.5, i ? 0 : 6.5, 0); to.add(o); to = o; return o;
    });
    const tube = part(new Grid(-3, -10, -3, 2, 6, 2).box(-2, -8, -2, 1, 0, 1, (x, y, z) => (Math.abs(x + 0.5) + Math.abs(z + 0.5) > 2.5 ? null : mod(y, 5) === 0 ? "steel:1.25" : `leather:${x < 0 ? 1.75 : 1.25}`)).box(-1, 1, -1, 0, 3, 0, "cream:2.75").box(0, 1, 0, 1, 2, 1, "rope:2.25"));
    tube.position.set(-8.8, -2, -2); tube.rotation.set(0.3, 0, -0.1); n.hips.add(tube);
    const wave = grip(n, "R", flag);
    return t => {
      const up = during(t, 9, 0, 3.4), point = during(t, 9, 4.2, 7.8);
      reach(n, "R", mix([-9.5, 5, 5.5], [-10.6, 13.4 + S(t * 5) * 0.5, 4.8], up)); wave(0.05, 0.2, 0.14 + up * (0.2 + S(t * 5) * 0.26)); cloths.forEach((c, i) => { c.rotation.y = S(t * 4 - i * 1.1) * (i ? 0.32 : 0.12); });
      reach(n, "L", mix([7.6, 1.5, 1], [14.5, 11.5, 3.5], point), [1, -0.4 + point * 0.2, -0.3]);
      look(n, 0.9 * Math.max(up, point), -0.04, 0.55 * during(t, 9, 4.2, 6), 0.06); n.tail.rotation.y = S(t * 9) * (0.2 + up * 0.18);
    };
  },
};

// 3 人の見た目。種族・肌・髪は、たがいに変える
const ROLES = {
  trader: { seed: 4, spec: { species: "human", hair: "short", hairColor: "ink", skin: "olive", eye: "leather", eyes: "calm", beard: "mustache" } },
  clerk: { seed: 5, spec: { species: "elf", hair: "bob", hairColor: "milk", skin: "umber", eye: "gold", eyes: "round" } },
  guide: { seed: 6, spec: { species: "dog", hair: "short", hairColor: "chestnut", skin: "fair", eye: "sea", eyes: "bright" } },
};
// 役目のある人を 1 人組む。kind は trader・clerk・guide。返した tick(t) を毎コマ呼ぶ。color は、受付の前垂れに使う工房の色
export function npc(kind, { color = "red" } = {}) {
  const { seed, spec } = ROLES[kind], a = build({ ...spec, wear: p => WEAR[kind](p, color), cover: h => COVER[kind](h, color) }), act = CARRY[kind](a.nodes);
  // 台の上にも立てるように、足元の高さは pose() のあとで戻す
  return { root: a.root, nodes: a.nodes, tick(t) { const y = a.root.position.y; pose(a, "idle", t, seed); act(t); a.root.position.y = y; } };
}

// 売り台の品は、通貨で買える 3 種だけ（PLAN.md の「通貨で買えるもの」）。飾り枠・壁紙・ステッカー
// 飾り枠。住人のアイコンに付ける物だと分かるように、真ん中に見本の人影を入れる
export function iconFrame(kind = 0) {
  const g = new Grid(-9, 0, -3, 9, 18, 3), c = ["gold", "timber", "sea", "bronze"][kind % 4];
  g.box(-6, 1, 0, 5, 12, 0, "cream:2.25").box(-2, 6, 0, 1, 9, 0, "slate:2").box(-4, 2, 0, 3, 4, 0, "slate:2").box(-1, 0, -2, 0, 9, -1, "timber:1");
  g.box(-7, 0, 0, 6, 13, 2, (x, y, z) => { const e = Math.min(x + 7, 6 - x, y, 13 - y); return e > 1 || (e === 0 && z > 1) ? null : `${c}:${e ? 2.25 : y === 0 || x === 6 ? 1.25 : 1.75}`; });
  if (kind % 4 === 0) { g.box(-2, 14, 0, 1, 15, 1, "gold:2").box(-1, 13, 2, 0, 14, 2, "red:2"); for (const x of [-7, 5]) for (const y of [0, 12]) g.box(x, y, 2, x + 1, y + 1, 2, "red:1.5"); }
  if (kind % 4 === 1) for (let i = -6; i < 6; i += 4) g.box(i, 0, 2, i + 1, 1, 2, "rope:2").box(i + 1, 12, 2, i + 2, 13, 2, "rope:2");
  if (kind % 4 === 2) for (let i = -7; i < 6; i += 4) g.box(i, 14, 0, i + 1, 14, 1, "sea:3").box(i + 1, 12, 2, i + 2, 13, 2, "sea:3");
  if (kind % 4 === 3) for (const [x, y] of [[-8, 9], [-8, 4], [6, 11], [6, 6], [6, 1], [-4, 13], [2, 13]]) g.box(x, y, 1, x + 1, y + 2, 2, "grass:2.25");
  return g;
}
// 壁紙の柄。roll は巻いた胴、drop は垂らした見本に使う
const PAPER = [["rose", (u, v) => mod(u, 6) < 2], ["sage", (u, v) => Math.abs(mod(u, 8) - 4) + Math.abs(mod(v, 8) - 4) < 3], ["mist", (u, v) => mod(u + (mod(v >> 2, 2) ? 4 : 0), 8) < 4 && mod(v, 4) < 2], ["ochre", (u, v) => mod(v, 7) < 2]];
const paperAt = (k, u, v) => { const [m, f] = PAPER[mod(k, 4)]; return f(u, v) ? `${m}:${m === "mist" ? 1 : 1.25}` : `${m}:2.75`; };
// 巻いた壁紙を、台木の上に 2 段で積む
export function paperRolls(len = 18) {
  const g = new Grid(0, 0, -10, len, 18, 10);
  [[-6, 1, 0], [0, 1, 1], [6, 1, 2], [-3, 6, 3], [3, 6, 4]].forEach(([cz, y0, k], n) => g.box(n & 1, y0, cz - 2, len - (n % 3), y0 + 4, cz + 2, (x, y, z) => {
    const a = Math.abs(y - y0 - 2), b = Math.abs(z - cz); if (a + b > 3) return null;
    return x === (n & 1) || x === len - (n % 3) ? (a + b === 0 ? "timber:1" : a + b === 2 ? "rope:1.25" : "cream:2.75") : Math.abs(x - len / 2) < 1 ? "red:2" : paperAt(k, x, y + z);
  }));
  for (const z of [-9, 9]) g.box(2, 0, z, 3, 3, z, "timber:1.5").box(len - 4, 0, z, len - 3, 3, z, "timber:1.5"); return g;
}
// 広げて垂らした壁紙の見本。下は巻いたまま残す
export function paperDrop(k = 0, w = 15, h = 36) {
  const g = new Grid(-9, 0, -3, 9, h + 3, 3), a = -(w >> 1);
  g.box(a, 3, 0, a + w - 1, h, 0, (x, y) => paperAt(k, x + 40, y)).box(a, 0, -2, a + w - 1, 4, 2, (x, y, z) => (Math.abs(y - 2) + Math.abs(z) > 3 ? null : x === a || x === a + w - 1 ? "cream:2.5" : paperAt(k, x + 40, y + z)));
  return g.box(a - 1, h + 1, -1, a + w, h + 2, 1, "timber:1.75");
}
// ステッカーの台紙。はがす前の小さな絵を 6 枚並べ、裏の支えで斜めに寝かせて置く（rotation.x = -0.9）
const STICKER = [["h.h", "hhh", ".h."], ["ww.", ".ww", "ww."], [".ll", "lll", "ll."], ["ggg", "gog", "ggg"], [".s.", "sss", "s.s"], ["pp.", "ppp", ".pp"]], INK = { h: "red:2.5", w: "sea:2.5", l: "green:2.75", g: "gold:2.25", o: "hide:1", s: "slate:2.5", p: "violet:1.5" };
export function stickerSheet(seed = 0) {
  const g = new Grid(-8, 0, -7, 8, 13, 3).box(-1, 7, -5, 0, 8, -1, "timber:1.25"); g.box(-7, 1, 0, 6, 11, 0, (x, y) => (mod(x, 5) === 2 && y !== 6 ? "cream:2.25" : "cream:3")).box(-7, 0, -1, 6, 0, 2, "timber:1.75");
  for (let i = 0; i < 6; i++) STICKER[(i + seed) % 6].forEach((r, y) => [...r].forEach((c, x) => g.set(-6 + (i % 3) * 5 - (i % 3 > 1 ? 1 : 0) + x, (i < 3 ? 10 : 5) - y, 1, INK[c]))); return g;
}
const priceTag = () => new Grid(-3, 0, -2, 3, 7, 2).box(-1, 0, -1, 0, 1, 0, "timber:1.25").box(-3, 2, 0, 2, 6, 0, "cream:2.75").box(-2, 4, 1, 1, 4, 1, "leather:1.5").set(-2, 5, 1, "red:2");
// 市場の売り場。日よけは売る人の上だけに架け、台の品と顔を隠さない
function booth([a, b]) {
  const g = new Grid(-40, 0, -48, 39, 72, 16), stripe = x => (mod(Math.floor((x + 40) / 6), 2) ? a : b);
  for (const x of [-37, 35]) g.box(x, 0, -44, x + 1, 62, -43, "timber:1.25").box(x, 0, -8, x + 1, 55, -7, (_, y) => `timber:${y < 3 ? 1 : 1.75}`).box(x, 56, -42, x + 1, 57, -9, "timber:1.25");
  g.box(-36, 55, -41, 35, 56, -40, "timber:1.5"); for (let z = -47; z < -3; z++) g.box(-39, 66 - Math.floor((z + 47) / 5), z, 38, 66 - Math.floor((z + 47) / 5), z, stripe);
  for (let x = -39; x < 39; x++) g.box(x, 54 - (mod(x + 40, 6) % 5 ? 1 : 0), -3, x, 57, -3, stripe(x));
  // 台。板の前面と、張り出した天板
  g.box(-32, 0, -3, 31, 11, 11, (x, y, z) => (z < 11 && x > -32 && x < 31 ? null : y < 2 ? "timber:0.75" : mod(z === 11 ? x : z, 8) === 0 ? "timber:0.75" : "timber:1.5")).box(-34, 12, -5, 33, 13, 13, (x, y, z) => (y === 13 ? `timber:${mod(z, 6) === 0 ? 1.75 : 2.5}` : "timber:1.25"));
  return g;
}
// 町の地図を掛けた案内板。小さな瓦の庇を載せる
function guideBoard() {
  const g = new Grid(-36, 0, -8, 35, 66, 8), out = new THREE.Group();
  for (const x of [-32, 28]) g.box(x, 0, -2, x + 3, 57, 1, (_, y) => (y < 5 ? "slate:1.75" : mod(y, 19) === 0 ? "timber:1" : "timber:1.75")); g.box(-28, 8, -1, 27, 55, 0, (x, y) => `timber:${mod(y, 8) === 0 ? 0.75 : 1.25}`);
  for (let r = 0; r < 4; r++) for (const s of [-1, 1]) g.box(-35, 57 + r * 2, s > 0 ? 6 - r * 2 : -7 + r * 2, 34, 58 + r * 2, s > 0 ? 7 - r * 2 : -6 + r * 2, (x, y) => `red:${mod(x + r * 3, 6) === 0 ? 0.75 : y & 1 ? 2.25 : 1.75}`);
  part(g, 0, 0, 0, out); part(F.chart(52, 30), -26, 22, 0.5, out); const l = label(["港の案内"], 44, 9, { bg: "#5c3e31", ink: "#f6f0e2", size: 74 }); l.position.set(0, 14.5, 1.2); out.add(l); return out;
}

export const yards = ({ yard, post, rows, put }) => {
  const add = (g, v, x, y, z, ry) => put(g, v instanceof Grid ? solidify(v) : v, x, y, z, ry), cast = (g, kind, x, y, z, ry) => { const n = npc(kind); put(g, n.root, x, y, z, ry); g.ticks.push(n.tick); return n; };
  const text = (g, s, w, h, x, y, z) => { const l = label([s], w, h, { bg: "#5c3e31", ink: "#f6f0e2", size: 50 }); l.position.set(x, y, z); g.add(l); };
  // 台の内側の踏み台。床を 1 段上げ、手元と胸の印が台の上に出るようにする
  const step = (w, d) => new Grid(-w, 0, -d, w, 6, d).box(-w, 0, -d, w - 1, 5, d - 1, (x, y, z) => (y === 5 ? `timber:${mod(z, 5) === 0 ? 1 : 1.75}` : "timber:1"));
  return {
    // 1 人ずつ順に一回りして、前と後ろを見せる
    npcs: ["役目のある人", () => yard(rows("p", 8, 4), g => [["trader", -25, 0.2], ["clerk", 9, -0.1], ["guide", 49, -0.3]].forEach(([k, x, a], i) => { const n = cast(g, k, x, 0, 0, a); g.ticks.push(t => { n.root.rotation.y = a + Math.PI * 2 * ease((mod(t + i * 5.4, 16) - 9) / 7); }); }), { wide: 154, tall: 62, ty: 21, el: 0.24, people: [, , , [-64, 0, 0.35]] })],
    npcTrader: ["市場の売り買い", () => yard(rows("p", 9, 6), g => {
      add(g, booth(["plum:2", "cream:2.75"]), 0, 0, -8); add(g, step(24, 9), 8, 0, -27); cast(g, "trader", 8, 6, -27, 0);
      [1, 0, 3].forEach((k, i) => add(g, paperDrop(k), [-9, 11, 28][i], 15, -47)); add(g, iconFrame(3), -27, 18, -47); add(g, iconFrame(2), -27, 36, -47);
      // 売る人の前は低い台紙だけにし、背のある品は両側へ寄せる
      add(g, iconFrame(0), -26, 14, -1, 0.18); add(g, iconFrame(1), -17, 14, -9, -0.06); add(g, stickerSheet(0), -1, 14, 2, 0.05).rotation.x = -0.9; add(g, stickerSheet(2), 12, 14, 0, -0.04).rotation.x = -0.9; add(g, paperRolls(14), 19, 14, -4);
      for (const x of [-13, 5, 27]) add(g, priceTag(), x, 14, 3, 0.1);
      text(g, "枠・壁紙・ステッカー", 48, 8, 0, 6.5, 4.2);
      place(g, barrel(), -52, 0, -30); post(g, 62, -36); for (const x of [-36, 36]) { add(g, F.wallLamp(), x, 32, -14); g.lamps.push([x, 38, -8, 0]); }
    }, { wide: 158, tall: 92, ty: 31, el: 0.26, people: [[-46, 12, 2.2], , , [44, 22, -2.45]] })],
    npcClerk: ["ギルドの受付", () => yard(rows("f", 7, 5), g => {
      const w = wall({ g, walls: [] }, "N", -80, -48, 160, (u, y) => (y < 18 ? planks(u, y) : y < 20 ? "timber:2.25" : y > 57 ? "timber:1.5" : plaster("rose", 5)(u, y + 40)));
      add(w, F.shelf(46, 4, "mail", { seed: 6, step: 13, y0: 2 }), 12, 0, 1); add(w, F.banner("red", 34), 128, 20, 1); add(w, F.wallLamp(), 106, 32, 1); g.lamps.push([26, 38, -39, 0]);
      add(g, step(30, 10), 0, 0, -28); add(g, F.counter(32, "red"), 0, 0, -7); cast(g, "clerk", -2, 6, -27, 0); text(g, "見本の工房　受付", 40, 9, -10, 9, 1.2); add(g, F.rug(28, 13, "red"), 0, 0, 24);
    }, { wide: 150, tall: 86, ty: 28, el: 0.3, people: [, [24, 22, -2.6]] })],
    npcGuide: ["船着場の案内", () => yard(["kkkkkkkk", "kkkkkkkk", "kkkkkkkk", "wwwffwww", "wwwffwww", "wwwffwww", "wwwwwwww"], g => {
      cast(g, "guide", -36, 0, -20, 0.4); add(g, guideBoard(), 35, 0, -46, -0.1); add(g, sign(), -70, 0, -34, 0.25); add(g, Port.cargo(1), -76, 0, -62, 0.2); add(g, Port.boat(1), 65, -9, 20, 0.04); post(g, -10, -62);
      for (const x of [-64, 52]) place(g, bollard(), x, 0, -17);
    }, { wide: 178, tall: 104, ty: 26, el: 0.34, people: [, [-6, 16, -2.45], , [13, 42, -2.6]] })],
  };
};
