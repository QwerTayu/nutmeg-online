// 選べる見た目の一覧と、それを短い文字列にする決まり。
// 順番は保存した文字列の意味になるので、足すときは後ろへ足す。
export const LOOK = {
  species: [["human", "人間"], ["elf", "エルフ"], ["beast", "獣人"]],
  ear: [["cat", "猫"], ["dog", "犬"], ["rabbit", "兎"]],
  skin: [["fair", "明るい桃"], ["rose", "桃"], ["olive", "小麦"], ["tan", "日焼け"], ["deep", "褐色"], ["umber", "濃い褐色"]],
  eyes: [["round", "まる"], ["bright", "ぱっちり"], ["calm", "おだやか"], ["smile", "にっこり"]],
  eye: [["leather", "茶"], ["sea", "青"], ["green", "緑"], ["gold", "金"], ["plum", "紫"], ["slate", "灰"]],
  beard: [["none", "なし"], ["stubble", "あごひげ"], ["mustache", "口ひげ"], ["full", "長いひげ"]],
  hair: [["short", "短髪"], ["shaggy", "無造作"], ["bob", "ボブ"], ["braid", "三つ編み"], ["tail", "ひとつ結び"], ["curly", "巻き毛"], ["long", "長髪"], ["bun", "おだんご"], ["buzz", "刈り上げ"]],
  hairColor: [["ink", "黒"], ["chestnut", "栗"], ["ginger", "赤毛"], ["flax", "亜麻"], ["milk", "白"], ["grizzle", "灰"], ["tide", "青"], ["coral", "桃"]],
  outfit: [["deckhand", "荷役"], ["navigator", "航海士"], ["smith", "職人"], ["merchant", "商人"]],
  dye: [["sea", "海"], ["navy", "紺"], ["green", "森"], ["red", "瓦"], ["plum", "葡萄"], ["hide", "革"], ["slate", "石"]],
  hat: [["none", "なし"], ["cap", "編み帽"], ["goggles", "ゴーグル"], ["circlet", "額飾り"], ["straw", "麦わら"], ["bandana", "頭巾"]],
};
const KEYS = Object.keys(LOOK);
export const START = { species: "human", ear: "cat", skin: "rose", eyes: "round", eye: "leather", beard: "none", hair: "short", hairColor: "chestnut", outfit: "deckhand", dye: "sea", hat: "none" };
export const encode = s => KEYS.map(k => LOOK[k].findIndex(o => o[0] === s[k]).toString(36)).join("");
// 知らない値や短い文字列は、初めの見た目で埋める
export const decode = t => Object.fromEntries(KEYS.map((k, i) => [k, LOOK[k][parseInt(t?.[i], 36)]?.[0] ?? START[k]]));
export const spec = s => ({ ...s, species: s.species === "beast" ? s.ear : s.species });
export const random = r => { const s = Object.fromEntries(KEYS.map(k => [k, LOOK[k][Math.floor(r() * LOOK[k].length)][0]])); if (r() < 0.65) s.beard = "none"; if (r() < 0.4) s.hat = "none"; return s; };
