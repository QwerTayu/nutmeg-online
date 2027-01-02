import { LOOK, type Look as Choice, MATERIAL_RAMPS, type MemberId } from "@nutmeg/shared";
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

const DYES = LOOK.dye.map(([value]) => value).filter(value => value !== "slate");

const hueOf = (hex: string) => new Color(hex).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace).h * 360;
const DYE_HUES = DYES.map((dye) => ({ dye, hue: hueOf(MATERIAL_RAMPS[dye][2]) }));

// 色相が近い布の色。上の段の「町にいる人」の丸の色（client/src/online.ts の avatarHue）と、衣装の色をそろえるのに使う。
export function dyeOf(hue: number): Choice["dye"] {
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

// 獣人でなくても耳を引く。順番と乱数を引く回数を変えると、未選択の人の姿が変わる。
export function initialLook(memberId: MemberId): Choice {
  return randomLook(dice(memberId), dyeOf(avatarHue(memberId)));
}

export function randomLook(roll: () => number, dye?: Choice["dye"]): Choice {
  const pick = <T extends string>(options: readonly (readonly [T, string])[]): T => options[Math.floor(roll() * options.length)]![0];
  return {
    species: pick(LOOK.species),
    ear: pick(LOOK.ear),
    skin: pick(LOOK.skin),
    eyes: pick(LOOK.eyes),
    eye: pick(LOOK.eye),
    beard: roll() < 0.65 ? "none" : pick(LOOK.beard),
    hair: pick(LOOK.hair),
    hairColor: pick(LOOK.hairColor),
    outfit: pick(LOOK.outfit),
    dye: dye ?? pick(LOOK.dye),
    hat: roll() < 0.4 ? "none" : pick(LOOK.hat),
  };
}

export function appearance({ species, ear, ...rest }: Choice): Look {
  return { species: species === "beast" ? ear : species, ...rest };
}

export function lookOf(memberId: MemberId): Look {
  return appearance(initialLook(memberId));
}
