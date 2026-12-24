// 衣装。どの種族にも同じものを着せられるように、体の外側へ 1 マスの厚みで重ねる。
// 塗りで済ませず、襟・折り返し・裾・帯は実際に出っ張らせる。左右は必ずどこかを崩す。
import { Vox, cloth } from "./vox.js";

const LR = ["L", "R"];
function trousers(p, mat, to = -6) {
  for (const s of LR) {
    p["leg" + s].box(-2, -6, -2, 1, -1, 1, cloth(mat, -10, -1, { hi: 2, seed: s === "L" ? 0 : 5 }));
    if (to < 0) p["shin" + s].box(-2, to, -2, 1, -1, 1, cloth(mat, -6, 5, { hi: 2, seed: 3 }));
  }
  p.torso.box(-4, 0, -2, 3, 1, 2, `${mat}:1`);
}
function boots(p, mat, top, { cuff = mat, cuffLv = 3 } = {}) {
  for (const s of LR) {
    const b = p["shin" + s];
    b.box(-2, -6, -2, 1, top, 1, cloth(mat, -6, top, { hi: 2, seed: 7 }));
    // 折り返しは外側と前後だけ。内側にも付けると両足が 1 枚の板に見える
    const [a, z] = s === "L" ? [-2, 2] : [-3, 1];
    b.shell(a, top, -3, z, top + 1, 2, (x, y) => `${cuff}:${y === top ? cuffLv - 1 : cuffLv}`);
    b.box(-2, -6, 2, 1, -5, 2, (x, y) => (y === -6 ? "dark:0" : `${mat}:2`)).box(-2, -6, -2, 1, -6, 1, "dark:0");
  }
}

export const OUTFITS = {
  // 荷役: 麻のシャツ、結んだ首巻き、肩に掛けた縄、折り返した長靴
  deckhand(p) {
    trousers(p, "slate", -2);
    boots(p, "leather", -3, { cuff: "leather", cuffLv: 2 });
    const t = p.torso;
    t.box(-4, 2, -2, 3, 9, 2, (x, y) => (y % 3 === 1 ? "slate:2" : "cream:3"));
    // 前を開けたベスト
    t.shell(-5, 2, -3, 4, 9, 3, (x, y, z) => (z === 3 && x >= -2 && x <= 1 ? null : cloth("sea", 1, 9, { hi: 2, base: 1, lo: 0 })(x, y, z)));
    t.box(-3, 2, 3, -3, 8, 3, "sea:2").box(2, 2, 3, 2, 8, 3, "sea:2").set(-3, 5, 4, "gold:2").set(-3, 3, 4, "gold:2");
    t.shell(-5, 0, -3, 4, 1, 3, (x, y) => `leather:${y ? 2 : 1}`).box(-1, 0, 4, 1, 1, 4, "gold:2").set(0, 1, 4, "leather:0");
    // 首巻き。結び目と端を右へずらす
    t.shell(-5, 8, -4, 4, 9, 4, (x, y) => `red:${y === 9 ? 3 : 2}`);
    t.box(-3, 7, 4, 1, 7, 4, "red:2").box(-3, 6, 5, -2, 7, 5, "red:3").box(-4, 4, 4, -3, 5, 5, "red:2").box(-1, 5, 4, -1, 6, 4, "red:1");
    // 縄は右肩から左腰へ 1 本。右の腰に束を下げる
    for (let i = 0; i < 7; i++) for (const z of [-4, 4]) if (z < 0 || i < 5) for (let k = 0; k < 3; k++) t.set(4 - i - k, 2 + i, z, `rope:${(i * 2 + k) % 3 ? 2 : 1}`);
    p.skirt = new Vox();
    for (const [y, a, b] of [[1, 4, 6], [0, 3, 7], [-1, 3, 7], [-2, 3, 7], [-3, 4, 6]])
      for (let x = a; x <= b; x++) if (y === 1 || y === -3 || x === a || x === b) p.skirt.box(x, y, -2, x, y, -1, `rope:${(x + y) & 1 ? 1 : 2}`);
    for (const s of LR) {
      p["arm" + s].shell(-3, -3, -3, 1, 2, 2, cloth("cream", -3, 2, { seed: 4 })).box(-2, 2, -2, 0, 2, 1, "cream:3");
      p["arm" + s].shell(-3, -4, -3, 1, -4, 2, "cream:3");
    }
    p.foreL.shell(-3, -4, -3, 1, -3, 2, "leather:1");
  },
  // 航海士: 前を開けた長い外套、立てた襟、片側だけの肩章と肩掛け鞄
  navigator(p) {
    trousers(p, "cream", -1);
    boots(p, "leather", -2, { cuff: "leather", cuffLv: 2 });
    const t = p.torso, coat = cloth("navy", -1, 9, { hi: 3, base: 2, lo: 1 });
    t.box(-4, 2, -2, 3, 9, 2, cloth("cream", 1, 9));
    t.shell(-5, 0, -3, 4, 9, 3, (x, y, z) => (z === 3 && x >= -1 && x <= 0 ? null : coat(x, y, z)));
    t.box(-2, 2, 3, -2, 9, 3, "gold:1").box(1, 0, 3, 1, 9, 3, "gold:1");
    for (const y of [7, 5, 3]) t.set(-4, y, 4, "gold:2").set(2, y, 4, "gold:2");
    t.paint("front", -4, 9, 4, [".llc.ll.", "..lccl..", "...cc...", "...c...."], { l: "navy:3", c: "cream:3" });
    // 立て襟（後ろを高く）
    t.shell(-6, 9, -4, 5, 9, 3, (x, y, z) => (z === 3 ? null : "navy:3")).box(-7, 9, -4, -7, 11, 0, "navy:3").box(6, 9, -4, 6, 11, 0, "navy:3").box(-7, 12, -4, -7, 12, -1, "gold:2").box(6, 12, -4, 6, 12, -1, "gold:2");
    t.shell(-5, 1, -3, 4, 2, 3, (x, y) => `leather:${y === 2 ? 2 : 1}`).box(-1, 1, 4, 0, 2, 4, "gold:2");
    // 斜め掛けの帯と、左腰の鞄
    for (let i = 0; i < 7; i++) t.box(-4 + i, 9 - i, 4, -2 + i, 9 - i, 4, "leather:2").box(-4 + i, 9 - i, -4, -2 + i, 9 - i, -4, "leather:1");
    p.skirt = new Vox();
    p.skirt.box(5, -3, -5, 7, 2, -1, cloth("hide", -3, 2, { hi: 2, base: 1, lo: 0 })).box(8, 0, -5, 8, 2, -1, "hide:2").box(8, 0, -3, 8, 0, -3, "gold:2");
    p.skirt.box(5, 3, -4, 6, 3, -2, "cream:3").box(-7, -3, -3, -6, 0, -2, "gold:1").box(-7, 1, -3, -6, 1, -2, "gold:2").box(-7, -4, -3, -6, -4, -2, "sea:3");
    // 前裾と後ろ裾。割れ目を残して別々に揺らす
    for (const [n, a, b] of [["flapL", -2, 2], ["flapR", -3, 1]]) {
      const f = (p[n] = new Vox()), o = n === "flapL" ? 2 : -3;
      f.box(a, -9, -1, b, 0, 0, (x, y, z) => (y === -9 ? "gold:1" : cloth("navy", -9, 0, { hi: 2, base: 2, lo: 1, seed: 2 })(x, y, z)));
      f.box(o, -9, 1, o, 0, 5, (x, y) => (y === -9 ? "gold:1" : `navy:${y < -5 ? 1 : 2}`));
      f.del(n === "flapL" ? -2 : 1, -9, 0).del(n === "flapL" ? -2 : 1, -9, -1);
    }
    for (const s of LR) {
      p["arm" + s].shell(-3, -4, -3, 1, 2, 2, cloth("navy", -8, 2, { seed: 3 })).box(-2, 2, -2, 0, 2, 1, "navy:3");
      p["fore" + s].box(-2, -6, -2, 0, -1, 1, cloth("leather", -5, 0, { hi: 2, base: 1, lo: 0 }));
      p["fore" + s].shell(-3, -3, -3, 1, 0, 2, (x, y) => (y === -3 ? "gold:1" : `navy:${y === -1 ? 2 : 3}`));
    }
    p.armL.box(-3, 3, -3, 3, 3, 2, "gold:2").box(2, 0, -3, 2, 2, 2, (x, y, z) => (y === 0 && z & 1 ? null : `gold:${y === 0 ? 1 : 2}`));
  },
  // 工房の職人: 厚い革の前掛け、額のゴーグル、片手だけの耐熱手袋、腰の工具
  smith(p) {
    trousers(p, "dark", -3);
    boots(p, "leather", -4, { cuff: "leather", cuffLv: 1 });
    const t = p.torso;
    t.box(-4, 2, -2, 3, 9, 2, cloth("green", 0, 9)).shell(-5, 2, -3, 4, 9, 3, cloth("green", 1, 9, { hi: 3, base: 2, lo: 1 }));
    t.box(-3, 9, 3, 2, 9, 3, "green:3").box(-1, 8, 3, 0, 9, 3, "skin:1");
    t.box(-3, 0, 4, 2, 7, 4, cloth("hide", -5, 7, { hi: 3, base: 1, lo: 0 }));
    t.box(-3, 7, 4, 2, 7, 4, "hide:2").box(-3, 8, 4, -3, 9, 4, "leather:1").box(2, 8, 4, 2, 9, 4, "leather:1");
    t.box(-3, 10, -3, -3, 10, 4, "leather:1").box(2, 10, -3, 2, 10, 4, "leather:1");
    for (let i = 0; i < 6; i++) t.set(-3 + i, 9 - i, -4, "leather:1").set(2 - i, 9 - i, -4, "leather:1");
    t.box(0, 4, 5, 2, 5, 5, "hide:0").set(1, 6, 5, "steel:2").set(1, 5, 5, "steel:1");
    t.shell(-5, 1, -3, 4, 2, 3, (x, y, z) => (z === 3 && x > -4 && x < 3 ? null : `leather:${y === 2 ? 2 : 1}`));
    t.box(-3, 1, 5, 2, 2, 5, (x, y) => `leather:${y === 2 ? 2 : 1}`).box(-2, 1, 6, -1, 2, 6, "steel:1");
    p.skirt = new Vox().box(-3, -5, 0, 2, 0, 1, (x, y) => (y === -5 ? "hide:0" : y > -2 && x < 0 ? "hide:1" : x === 2 || y === -4 ? "hide:0" : "hide:1"));
    p.skirt.del(-3, -5, 0).del(-3, -5, 1).set(1, -3, 1, "dark:1").set(1, -4, 1, "dark:1").set(0, -3, 1, "dark:1");
    // 右腰の金槌
    p.skirt.box(-7, -5, -4, -7, 1, -4, "leather:3").box(-8, 2, -5, -6, 3, -3, "steel:1").box(-8, 3, -5, -6, 3, -3, "steel:2");
    for (const s of LR) {
      p["arm" + s].shell(-3, -2, -3, 1, 2, 2, cloth("green", -3, 2, { seed: 6 })).box(-2, 2, -2, 0, 2, 1, "green:3");
      p["arm" + s].shell(-3, -3, -3, 1, -3, 2, "green:3");
    }
    p.foreR.shell(-3, -6, -3, 1, -2, 2, cloth("leather", -6, -2)).box(-2, -6, -2, 0, -6, 1, "leather:1");
    p.foreR.shell(-4, -2, -4, 2, -1, 3, (x, y) => `red:${y === -1 ? 2 : 1}`);
    p.foreL.shell(-3, -3, -3, 1, -2, 2, "cream:2");
  },
  // 市場の商人: 首まわりの厚い肩掛け、腰布、背負い籠と積み荷
  merchant(p) {
    trousers(p, "leather", -3);
    boots(p, "leather", -4, { cuff: "cream", cuffLv: 2 });
    const t = p.torso;
    t.box(-4, 2, -2, 3, 9, 2, cloth("cream", 0, 9)).shell(-5, 0, -3, 4, 5, 3, cloth("cream", -1, 6, { hi: 2 }));
    t.shell(-5, 1, -3, 4, 3, 3, (x, y) => `gold:${y === 3 ? 2 : y === 2 ? 1 : 0}`).box(2, -2, 4, 3, 2, 4, (x, y) => `gold:${y === -2 ? 0 : x === 2 ? 2 : 1}`);
    // 肩掛け。裾の柄は 2 色、右だけ長い
    t.shell(-6, 5, -4, 5, 9, 4, (x, y, z) => (y === 5 ? "cream:3" : y === 6 ? ((x + z) & 2 ? "gold:2" : "red:1") : cloth("red", 4, 9, { hi: 3, base: 2, lo: 1 })(x, y, z)));
    t.box(-5, 9, -3, 4, 9, 3, "red:2");
    t.box(-6, 3, 4, -3, 4, 4, (x, y) => (y === 3 ? "cream:3" : "red:1"));
    // 首まわりのたるみ。顎を少し隠す
    t.shell(-7, 9, -5, 6, 10, 6, (x, y) => `red:${y === 10 ? 3 : 1}`);
    t.box(1, 8, 7, 3, 10, 7, "gold:2").set(2, 9, 7, "sea:2");
    p.skirt = new Vox();
    p.skirt.box(-4, -4, 0, 1, 0, 0, cloth("cream", -4, 1, { hi: 3 })).box(-4, -4, 0, 0, -4, 0, "sea:2");
    for (const s of LR) {
      p["arm" + s].shell(-3, -4, -3, 1, 1, 2, cloth("cream", -6, 1, { seed: 5 }));
      p["fore" + s].shell(-3, -3, -3, 1, 0, 2, (x, y) => `cream:${y === -3 ? 3 : 1}`);
    }
    for (const s of LR) p["arm" + s].box(-3, 0, -3, 1, 3, 2, (x, y) => (y === 0 ? "cream:3" : y === 1 ? (x & 2 ? "gold:2" : "red:1") : y === 3 ? "red:3" : "red:2"));
    // 籠は 1 段ごとに半目ずらした編み目
    const k = (p.pack = new Vox());
    k.box(-5, -7, -7, 4, 3, -1, (x, y, z) => (y === 3 ? "leather:1" : ((x + z + 40) >> 1) + y & 1 ? "rope:1" : "leather:2"));
    k.shell(-6, 3, -8, 5, 4, 0, (x, y) => `rope:${y === 4 ? 2 : 1}`).box(-5, 4, -7, 4, 4, -1, "leather:0");
    k.box(-4, 4, -6, -1, 10, -4, (x, y) => (y === 9 ? "red:2" : y === 10 ? "sea:3" : `sea:${x === -4 ? 1 : 2}`));
    k.box(1, 4, -6, 3, 6, -4, "red:2").box(1, 6, -6, 2, 6, -5, "red:3").set(2, 7, -5, "leather:1").box(0, 4, -3, 2, 6, -2, "gold:2").box(0, 6, -3, 1, 6, -2, "gold:3").set(3, 7, -5, "green:3");
    k.box(-4, 4, -3, -2, 5, -2, "green:2").box(-4, 6, -3, -3, 6, -2, "green:3");
  },
};

// かぶり物は衣装と別の部品。耳が上に出る種族でも、耳の位置には干渉しない高さで作る。
export const HATS = {
  none() {},
  cap(h) {
    // 編み地の折り返し。縦のうねを 2 マスごとに出す
    h.shell(-7, 7, -6, 6, 9, 6, (x, y, z) => `red:${y === 9 ? 3 : (x + z + 40) & 1 ? 1 : 2}`);
    h.box(-6, 10, -5, 5, 11, 5, (x, y, z) => ((x + 20) % 4 === 0 ? "red:1" : y === 11 ? "red:3" : "red:2")).box(-5, 12, -5, 4, 12, 3, "red:2").box(-3, 13, -5, 2, 13, 0, "red:3").box(-1, 13, -7, 1, 14, -5, "cream:3");
  },
  goggles(h) {
    h.shell(-6, 8, -5, 5, 9, 5, (x, y, z) => (Math.abs(x + 0.5) > 5 && Math.abs(z) === 5 ? null : `leather:${y === 9 ? 2 : 1}`));
    // 額の上へ押し上げた形。左右で硝子の光の位置を変える
    for (const x of [-5, 1]) {
      h.box(x, 7, 5, x + 3, 10, 7, (_, y) => `gold:${y === 10 ? 2 : 1}`).box(x + 1, 8, 7, x + 2, 9, 7, "sea:1").set(x + (x < 0 ? 1 : 2), 9, 7, "sea:3");
    }
  },
  straw(h) {
    // 麦わら。編み目は 2 マスごとに段を変え、つばの右を少し反らす
    const w = (x, y, z) => `rope:${((x + 40) >> 1) + ((z + 40) >> 1) & 1 ? 1 : 2}`;
    h.box(-10, 8, -9, 9, 8, 9, (x, y, z) => (Math.hypot(x + 0.5, z) > 10.2 || (Math.abs(x + 0.5) < 5 && Math.abs(z) < 5) ? null : w(x, y, z))).box(8, 9, -4, 9, 9, 4, "rope:2");
    h.box(-6, 9, -5, 5, 11, 5, (x, y, z) => (y < 11 && Math.abs(x + 0.5) > 5 || y < 11 && Math.abs(z) === 5 ? (y === 9 ? "red:2" : "red:1") : w(x, y, z))).box(-5, 12, -4, 4, 13, 4, (x, y, z) => (y === 13 && (Math.abs(x + 0.5) > 4 || Math.abs(z) === 4) ? null : w(x, y, z)));
  },
  bandana(h) {
    h.shell(-6, 7, -5, 5, 9, 5, (x, y, z) => `sea:${y === 7 ? 1 : (x + z + 40) % 5 === 0 ? 3 : 2}`).box(-6, 10, -5, 5, 10, 5, (x, y, z) => `sea:${(x * 3 + z + 60) % 7 === 0 ? 3 : 2}`).box(-4, 11, -4, 3, 11, 3, "sea:2");
    h.box(-2, 6, -7, 1, 8, -6, "sea:1").box(-4, 3, -7, -3, 6, -7, "sea:2").box(1, 2, -7, 2, 6, -7, "sea:3");
  },
  circlet(h) {
    // 髪の表面に沿わせる。外へ出すと帽子のつばに見える
    h.box(-6, 7, -4, -6, 7, 3, "gold:2").box(5, 7, -4, 5, 7, 3, "gold:2").box(-5, 7, -5, 4, 7, -5, "gold:2").box(-5, 7, 5, 4, 7, 5, "gold:2");
    h.box(-1, 6, 6, 0, 8, 6, "gold:2").set(-1, 7, 6, "sea:3").set(0, 7, 6, "sea:2");
  },
};

// 染める色が変わる布。ほかの色は、どの衣装でも共通の革や金具
export const MAIN = { deckhand: "sea", navigator: "navy", smith: "green", merchant: "red" };

export const CAST = [
  { id: "deckhand", label: "人間の荷役", species: "human", outfit: "deckhand", hat: "cap", hair: "short", hairColor: "grizzle", skin: "deep", eye: "leather", beard: "full" },
  { id: "navigator", label: "エルフの航海士", species: "elf", outfit: "navigator", hat: "circlet", hair: "braid", hairColor: "flax", skin: "fair", eye: "sea" },
  { id: "smith", label: "猫の職人", species: "cat", outfit: "smith", hat: "goggles", hair: "shaggy", hairColor: "ginger", skin: "tan", eye: "green" },
  { id: "merchant", label: "兎の商人", species: "rabbit", outfit: "merchant", hat: "none", hair: "bob", hairColor: "milk", skin: "rose", eye: "leather" },
];
