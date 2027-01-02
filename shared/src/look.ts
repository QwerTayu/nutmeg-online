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
} as const;
export type Look = { [K in keyof typeof LOOK]: typeof LOOK[K][number][0] };
export type LookCode = string & { readonly __look: unique symbol };
const keys = Object.keys(LOOK) as (keyof Look)[];

export function parseLook(raw: unknown): LookCode | null {
  if (typeof raw !== "string" || raw.length !== keys.length) return null;
  return keys.every((key, i) => LOOK[key][parseInt(raw[i]!, 36)]) ? raw as LookCode : null;
}

export function encodeLook(look: Look): LookCode {
  return keys.map(key => LOOK[key].findIndex(([value]) => value === look[key]).toString(36)).join("") as LookCode;
}

// 選択肢を足したあと、前の画面のままの人には知らない値が届く。町が止まらないよう、初めの値で描く。
export function decodeLook(code: LookCode): Look {
  return Object.fromEntries(keys.map((key, i) => [key, (LOOK[key][parseInt(code[i]!, 36)] ?? LOOK[key][0])[0]])) as Look;
}
