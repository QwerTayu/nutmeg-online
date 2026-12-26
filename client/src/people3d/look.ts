import { MATERIAL_RAMPS, type MemberId } from "@nutmeg/shared";
import { Color, SRGBColorSpace } from "three";
import { avatarHue } from "../online";
import type { Beard, Eyes, Hair, Species } from "./body";
import type { Hat, Outfit } from "./outfits";
import type { HairName, MaterialName, SkinName } from "./vox";

// 住人の姿。選べる値は、見本の docs/design/voxel/src/look.js の一覧と同じ。
export type Look = {
  readonly species: Species;
  readonly skin: SkinName;
  readonly eyes: Eyes;
  readonly eye: MaterialName;
  readonly beard: Beard;
  readonly hair: Hair;
  readonly hairColor: HairName;
  readonly outfit: Outfit;
  readonly dye: MaterialName;
  readonly hat: Hat;
};

// 種族は、人間・エルフ・獣人から選び、獣人なら、猫・犬・兎から選ぶ。
const SPECIES = ["human", "elf", "beast"] as const;
const BEASTS = ["cat", "dog", "rabbit"] as const;
const SKINS: readonly SkinName[] = ["fair", "rose", "olive", "tan", "deep", "umber"];
const EYES: readonly Eyes[] = ["round", "bright", "calm", "smile"];
const EYE_COLORS: readonly MaterialName[] = ["leather", "sea", "green", "gold", "plum", "slate"];
const BEARDS: readonly Beard[] = ["none", "stubble", "mustache", "full"];
const HAIRS: readonly Hair[] = ["short", "shaggy", "bob", "braid", "tail", "curly", "long", "bun", "buzz"];
const HAIR_COLORS: readonly HairName[] = ["ink", "chestnut", "ginger", "flax", "milk", "grizzle", "tide", "coral"];
const OUTFITS: readonly Outfit[] = ["deckhand", "navigator", "smith", "merchant"];
const HATS: readonly Hat[] = ["none", "cap", "goggles", "circlet", "straw", "bandana"];
// 衣装の布の色。色相のない石の色（slate）は、丸の色と結び付けられないので使わない。
const DYES: readonly MaterialName[] = ["sea", "navy", "green", "red", "plum", "hide"];

const hueOf = (hex: string) => new Color(hex).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace).h * 360;
const DYE_HUES = DYES.map((dye) => ({ dye, hue: hueOf(MATERIAL_RAMPS[dye][2]) }));

// 色相が近い布の色。上の段の「町にいる人」の丸の色（client/src/online.ts の avatarHue）と、衣装の色をそろえるのに使う。
export function dyeOf(hue: number): MaterialName {
  const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  return DYE_HUES.reduce((best, next) => (apart(next.hue, hue) < apart(best.hue, hue) ? next : best)).dye;
}

// ID から決まる 0〜1 の数の列（文字を FNV-1a で 1 つの数にまとめ、mulberry32 で引く）。
export function dice(id: string): () => number {
  let state = 0x811c9dc5;
  for (const char of id) state = Math.imul(state ^ char.charCodeAt(0), 0x01000193);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// メンバーの姿。ID だけから決まるので、同じ人はどの画面でも、つなぎ直しても同じ姿になる。
// 姿を選ぶ画面ができるまでの決め方（段階 24 のあと。PLAN.md）。ひげとかぶり物は、見本と同じ割合で、なしを多くする。
export function lookOf(memberId: MemberId): Look {
  const roll = dice(memberId);
  const pick = <T>(options: readonly T[]): T => options[Math.floor(roll() * options.length)] as T;
  const species = pick(SPECIES);
  const beast = pick(BEASTS);
  return {
    species: species === "beast" ? beast : species,
    skin: pick(SKINS),
    eyes: pick(EYES),
    eye: pick(EYE_COLORS),
    beard: roll() < 0.65 ? "none" : pick(BEARDS),
    hair: pick(HAIRS),
    hairColor: pick(HAIR_COLORS),
    outfit: pick(OUTFITS),
    dye: dyeOf(avatarHue(memberId)),
    hat: roll() < 0.4 ? "none" : pick(HATS),
  };
}
