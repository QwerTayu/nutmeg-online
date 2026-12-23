// 体・顔・髪・種族の部品。体型は全員共通で、種族の違いは耳と尻尾だけに出す。
// 座標は部品ごとのローカル。+z が正面、+x が本人の左手側。
import { Vox, cloth } from "./vox.js";

export const JOINTS = {
  hips: [0, 12, 0], torso: [0, 0, 0], head: [0, 10, 0],
  armL: [6, 9, 0], armR: [-6, 9, 0], foreL: [0, -4, 0], foreR: [0, -4, 0],
  legL: [2, 0, 0], legR: [-2, 0, 0], shinL: [0, -6, 0], shinR: [0, -6, 0],
  tail: [0, 2, -3], flapL: [2, 1, -3], flapR: [-2, 1, -3], skirt: [0, 1, 3], pack: [0, 5, -4],
  earL: [0, 0, 0], earR: [0, 0, 0],
};
export const PARENT = {
  torso: "hips", head: "torso", armL: "torso", armR: "torso", foreL: "armL", foreR: "armR",
  legL: "hips", legR: "hips", shinL: "legL", shinR: "legR", tail: "hips", flapL: "hips", flapR: "hips",
  skirt: "hips", pack: "torso", earL: "head", earR: "head", lids: "head",
};

export function baseBody() {
  const p = {};
  const part = n => (p[n] ??= new Vox());
  const skin = (a, b, s) => cloth("skin", a, b, { seed: s });
  part("torso").box(-4, 0, -2, 3, 9, 2, skin(0, 9, 1));
  for (const s of ["L", "R"]) {
    part("arm" + s).box(-2, -4, -2, 0, 1, 1, skin(-8, 1, 2));
    part("fore" + s).box(-2, -6, -2, 0, -1, 1, skin(-6, 3, 4));
    part("leg" + s).box(-2, -6, -2, 1, -1, 1, "skin:1");
    part("shin" + s).box(-2, -6, -2, 1, -1, 1, "skin:1");
  }
  return p;
}

// 頭は 10×9×9。目の高さは下から 3〜4 段目に置き、額と髪の量で幼さを出す。
// 目の形。上の 2 行が目、w は白目、I と i は瞳、l は上のまぶた
const EYES = {
  round: ["..wI..Iw..", "..wi..iw.."],
  bright: ["..Iw..wI..", "..Ii..iI.."],
  calm: ["..ll..ll..", "..wi..iw.."],
  smile: ["..ll..ll..", ".l......l."],
};
export function head(p, { brow = 1, beard = "none", eyes = "round" } = {}) {
  const h = (p.head = new Vox());
  h.box(-5, 0, -4, 4, 8, 4, (x, y) => (y === 0 ? "skin:1" : y >= 6 ? "skin:3" : "skin:2"));
  h.paint("front", -5, 5, 4, [
    "..bb..bb..",
    ...EYES[eyes],
    ".c..nn..c.",
    "....mm....",
  ], { b: `hair:${brow}`, w: "white:0", I: "iris:0", i: "iris:1", n: "skin:1", c: "blush:0", m: "mouth:0", l: "lash:0" });
  if (beard === "stubble") h.paint("front", -5, 1, 5, [".bb....bb.", "..bbbbbb.."], { b: "hair:1" });
  if (beard === "mustache") h.paint("front", -5, 2, 5, ["..cc..cc..", ".bb....bb."], { b: "hair:1", c: "hair:2" });
  if (beard === "full") {
    h.paint("front", -5, 2, 5, ["b..cccc..b", "bbc....cbb", "bbbccccbbb", ".bbbbbbbb."], { b: "hair:1", c: "hair:3" });
    h.box(-6, 0, 1, -6, 4, 4, "hair:1").box(5, 0, 1, 5, 4, 4, "hair:1");
    h.box(-4, -1, 3, 3, -1, 5, "hair:1").box(-2, -2, 3, 1, -2, 5, "hair:2");
  }
  // まばたきの時だけ出すまぶた。
  p.lids = new Vox().paint("front", -5, 4, 4, ["..ss..ss..", "..kk..kk.."], { s: "skin:2", k: "skin:0" });
}

const strand = (x, y, z) => {
  // 毛束は縦 2〜3 マスの帯。束の頭を明るく、根元と毛先を暗く。
  const s = [2, 2, 1, 2, 3, 3, 2, 1][(((x + 20) >> 1) * 3 + ((z + 20) >> 1)) & 7];
  return `hair:${y >= 9 ? (s === 1 ? 2 : s) : y <= 2 ? 1 : s === 3 ? 2 : s}`;
};

export const HAIR = {
  short(h) {
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, 5, -4, -6, 9, 2, strand).box(5, 5, -4, 5, 9, 2, strand);
    h.box(-5, 2, -5, 4, 9, -5, strand).box(-6, 3, -4, -6, 4, -1, strand).box(5, 3, -4, 5, 4, -1, strand);
    h.paint("front", -5, 9, 5, ["abbaabbbab", "abb.aabbab", "a....abb.b", ".......b.."], { a: "hair:1", b: "hair:2" });
    h.box(-3, 10, -3, 2, 10, 2, strand).box(0, 10, 3, 3, 10, 4, "hair:3");
  },
  braid(h) {
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, 1, -4, -6, 9, 3, strand).box(5, 3, -4, 5, 9, 3, strand);
    h.box(-5, 0, -5, 4, 9, -5, strand);
    // 背中へ落ちる髪は、長さの違う 5 本の束に分け、1 本おきに 1 マス浮かせる
    [[-5, -2, 1], [-3, -5, 2], [-1, -6, 1], [1, -4, 2], [3, -1, 1]].forEach(([x, y0, l], i) => {
      h.box(x, y0, -6 - (i % 2), x + 1, 5 + (i % 2), -6, (_, y) => `hair:${y <= y0 + 1 ? 1 : y > 3 ? 3 : l}`);
    });
    h.paint("front", -5, 9, 5, ["bbbabbbbbb", "bbba.bbbbb", "bba...abbb", "ba......ab", "b........b"], { a: "hair:1", b: "hair:2" });
    // 片側だけ、肩の前へ流す三つ編み
    [0, -1, -2, -3, -4, -5, -6].forEach((y, i) => h.box(-6 + (i % 2), y, 4, -5 + (i % 2), y, 5, i % 2 ? "hair:3" : "hair:1"));
    h.box(-6, -7, 4, -5, -7, 5, "red:2").set(-5, -8, 4, "hair:2");
    h.box(-6, 1, 4, -6, 3, 4, "hair:2");
  },
  shaggy(h) {
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, 3, -4, -6, 9, 3, strand).box(5, 3, -4, 5, 9, 3, strand);
    h.box(-5, 1, -5, 4, 9, -5, strand).box(-6, 1, -3, -6, 2, 0, strand).box(5, 1, -3, 5, 2, 0, strand);
    h.paint("front", -5, 9, 5, ["bbabbbabbb", "bbabbbabbb", "ba.bba.abb", ".....b...a"], { a: "hair:1", b: "hair:2" });
    h.box(-6, 5, 4, -6, 9, 5, "hair:2").box(5, 5, 4, 5, 9, 5, "hair:1");
    h.box(-4, 0, -6, -3, 3, -6, "hair:1").box(1, 0, -6, 2, 4, -6, "hair:1").box(-1, 10, -2, 1, 10, 3, "hair:3");
  },
  bob(h) {
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, 1, -4, -6, 9, 4, strand).box(5, 1, -4, 5, 9, 4, strand);
    h.box(-5, 1, -5, 4, 9, -5, strand).box(-6, 0, -3, -6, 0, 3, "hair:1").box(5, 0, -3, 5, 0, 3, "hair:1");
    h.box(-4, 0, -6, -2, 6, -6, strand).box(1, 1, -6, 3, 7, -6, strand);
    h.paint("front", -5, 9, 5, ["bbbbbabbbb", "bbbbbabbbb", "abbba.abba", "b........b", "b........b"], { a: "hair:1", b: "hair:2" });
  },
};

Object.assign(HAIR, {
  buzz(h) {
    h.box(-5, 9, -4, 4, 9, 4, (x, y, z) => `hair:${(x + z) & 2 ? 1 : 2}`).box(-5, 4, -5, 4, 8, -5, "hair:1").box(-6, 5, -4, -6, 8, 1, "hair:1").box(5, 5, -4, 5, 8, 1, "hair:1");
    h.paint("front", -5, 8, 5, ["bbbbbbbbbb", "b........b"], { b: "hair:1" });
  },
  tail(h) {
    // 高い位置で 1 つに結ぶ。毛先は左へ流す
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, 4, -4, -6, 9, 3, strand).box(5, 4, -4, 5, 9, 3, strand).box(-5, 3, -5, 4, 9, -5, strand);
    h.paint("front", -5, 9, 5, ["bbbbabbbbb", "bbba..abbb", "ba......ab"], { a: "hair:1", b: "hair:2" });
    h.box(-2, 8, -7, 1, 11, -6, "red:2").box(-2, 9, -9, 2, 12, -8, "hair:3");
    [[8, 0], [6, 0], [4, 1], [2, 1], [0, 2], [-2, 3]].forEach(([y, dx], i) => h.box(-2 + dx, y, -10 + (i > 3 ? 1 : 0), 1 + dx - (i > 4 ? 1 : 0), y + 1, -8, `hair:${[3, 2, 2, 1, 2, 1][i]}`));
  },
  curly(h) {
    // 2 マスの巻き毛の塊を、頭のまわりへ互い違いに付ける
    const curl = (x, y, z) => { const v = ((x >> 1) * 5 + (y >> 1) * 3 + (z >> 1) * 7) & 7; return `hair:${v < 2 ? 1 : v > 5 ? 3 : 2}`; };
    h.box(-6, 9, -5, 5, 10, 4, curl).box(-4, 11, -4, 3, 11, 3, curl).box(-7, 2, -4, -6, 9, 3, curl).box(5, 2, -4, 6, 9, 3, curl).box(-5, 1, -6, 4, 9, -5, curl).box(-3, 2, -7, 2, 8, -7, curl);
    for (const [x, y, w] of [[-6, 8, 3], [-3, 9, 2], [-1, 8, 3], [2, 9, 2], [4, 8, 2]]) h.box(x, y, 5, x + w - 1, y + 2, 6, curl);
    h.box(-7, 5, 4, -6, 8, 5, curl).box(5, 6, 4, 6, 9, 5, curl);
  },
  long(h) {
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, -3, -4, -6, 9, 3, strand).box(5, -3, -4, 5, 9, 3, strand).box(-5, -5, -5, 4, 9, -5, strand).box(-4, -7, -6, 3, 6, -6, strand);
    h.paint("front", -5, 9, 5, ["bbbabbbbbb", "bba..abbbb", "ba.....abb", "b.......ab"], { a: "hair:1", b: "hair:2" });
    h.box(-6, -2, 4, -6, 6, 4, "hair:2").box(5, -3, 4, 5, 7, 4, "hair:2").del(-6, -3, -4).del(5, -3, 3).box(6, 3, 1, 6, 5, 3, "sea:3").set(6, 4, 2, "gold:2");
  },
  bun(h) {
    h.box(-5, 9, -4, 4, 9, 4, strand).box(-6, 4, -4, -6, 9, 3, strand).box(5, 4, -4, 5, 9, 3, strand).box(-5, 2, -5, 4, 9, -5, strand);
    h.paint("front", -5, 9, 5, ["bbbbbbabbb", "bbbbba.abb", "abba....ab"], { a: "hair:1", b: "hair:2" });
    h.box(-3, 10, -5, 2, 13, -1, (x, y, z) => ((x === -3 || x === 2) && (y === 13 || z === -5) ? null : `hair:${y === 13 ? 3 : (x + y) & 1 ? 2 : 1}`)).box(-5, 11, -3, 4, 11, -3, "timber:2");
  },
});

export const SPECIES = {
  human() {},
  elf(p) {
    // 水平に近い長い耳。先へ行くほど細く、少し上げる。
    for (const [n, s] of [["earL", 1], ["earR", -1]]) {
      const e = (p[n] = new Vox());
      const at = (i, y, z, c) => e.set(s > 0 ? i : -i - 1, y, z, c);
      for (let i = 6; i <= 11; i++) {
        const lift = i >= 10 ? 2 : i >= 8 ? 1 : 0, tall = i <= 7 ? 3 : i <= 9 ? 2 : 1;
        for (let k = 0; k < tall; k++) at(i, 3 + lift + k, 0, k === 0 && i < 10 ? "skin:1" : i >= 10 ? "blush:0" : "skin:2");
        if (i <= 8) at(i, 3 + lift, -1, "skin:1");
      }
    }
  },
  cat(p) {
    // 段で細くなる三角。外側の辺を垂直に、内側を斜めにして、開いた角度を作る
    for (const [n, s] of [["earL", 1], ["earR", -1]]) {
      const e = (p[n] = new Vox());
      [4, 4, 3, 2, 1].forEach((w, r) => {
        for (let i = 0; i < w; i++) for (const z of [-2, -1, 0]) {
          if (z === -2 && r > 2) continue;
          const x = 4 - i, inner = z === 0 && r < 3 && i > 0 && i < w - 1;
          e.set(s > 0 ? x : -x - 1, 10 + r, z, inner ? "inner:0" : r > 2 ? "hair:3" : z < 0 ? "hair:1" : "hair:2");
        }
      });
    }
    const t = (p.tail = new Vox());
    const path = [[0, 0], [0, -1], [-1, -2], [-1, -3], [0, -4], [1, -5], [2, -5], [3, -5], [4, -5], [5, -4]];
    path.forEach(([y, z], i) => t.box(-1, y, z - 1, 0, y + 1, z, i > 7 ? "cream:3" : i % 3 === 2 ? "hair:1" : "hair:2"));
  },
  dog(p) {
    // 垂れ耳。根元は頭の上、先は頬の横へ落とす
    for (const [n, s] of [["earL", 1], ["earR", -1]]) {
      const e = (p[n] = new Vox()), at = (i, y, z, c) => e.set(s > 0 ? i : -i - 1, y, z, c);
      for (let z = -2; z <= 1; z++) { at(4, 10, z, "hair:2"); at(5, 10, z, "hair:3"); at(6, 10, z, "hair:3"); for (let y = 4; y < 10; y++) if (!(y === 4 && (z === -2 || z === 1))) { at(6, y, z, `hair:${y < 6 ? 0 : 1}`); if (y > 4 && y < 9) at(7, y, z, `hair:${y > 7 ? 2 : 1}`); } }
    }
    const t = (p.tail = new Vox());
    [[0, 0], [1, -1], [2, -2], [4, -3], [6, -3], [8, -2]].forEach(([y, z], i) => t.box(-1, y, z - 1, 0, y + 2, z, i > 3 ? "cream:3" : i & 1 ? "hair:3" : "hair:2"));
  },
  rabbit(p) {
    for (const [n, x, bend] of [["earL", 1, false], ["earR", -4, true]]) {
      const e = (p[n] = new Vox());
      e.box(x, 10, -1, x + 2, bend ? 14 : 17, 0, (_, y) => (y > 15 ? "hair:3" : "hair:2"));
      e.box(x + 1, 11, 0, x + 1, bend ? 14 : 16, 0, "inner:0");
      // 片耳だけ前へ折る
      if (bend) e.box(x, 14, 1, x + 2, 15, 2, "hair:3").box(x, 11, 3, x + 2, 15, 3, "hair:2").box(x, 15, -1, x + 2, 15, 0, "hair:3");
      else e.del(x, 17, -1).del(x, 17, 0);
    }
    p.tail = new Vox().box(-2, -1, -2, 1, 2, 0, "hair:3").box(-1, 0, -3, 0, 1, -3, "cream:3");
  },
};
