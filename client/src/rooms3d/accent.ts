import { Color } from "three";
import { color } from "../voxel/grid";

// ギルドの色（guilds の #rrggbb）を、ボクセルの素材に置き換える。素材は 4 段の色の組なので、陰と縁の濃淡がそのまま付く。
// 選ぶのは、布や塗りに使って見分けの付く素材だけ。石・木・灰色は、壁や机と混ざるので入れない。
const ACCENTS = ["red", "hide", "ochre", "gold", "grass", "green", "bronze", "sea", "plum", "rose"] as const;
// 家具の差し色で、いちばん広い面に使う段（椅子の座面・敷物）。
const STAGE = 1.75;

// OKLab の [明るさ, 緑〜赤, 青〜黄]。見た目の近さを、距離で比べるため。
function oklab({ r, g, b }: Color): readonly [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// ギルドの色に、いちばん近く見える素材の名前。明るさは段で変わるので、色みの違いより軽く見る。
export function accentOf(hex: string): string {
  const [L, a, b] = oklab(new Color(hex));
  const distance = (name: string) => {
    const [l, c, d] = oklab(color(`${name}:${STAGE}`));
    return Math.hypot((L - l) * 0.5, a - c, b - d);
  };
  return ACCENTS.reduce((best, name) => (distance(name) < distance(best) ? name : best));
}
