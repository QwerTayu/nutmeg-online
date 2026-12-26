import { type MemberId, WORLD_SCALE } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { VOXELS } from "../view3d";
import { type Look, dyeOf, lookOf } from "./look";
import { type Gait, pose } from "./motion";
import { type Figure, build } from "./rig";

// 見本（docs/design/voxel/src/outfits.js の CAST）の 4 人。triangles は、見本の rig.js で組み立てて数えた三角形の数。
const SAMPLE: readonly (Look & { triangles: number })[] = [
  { species: "human", outfit: "deckhand", hat: "cap", hair: "short", hairColor: "grizzle", skin: "deep", eyes: "round", eye: "leather", beard: "full", dye: "sea", triangles: 6584 },
  { species: "elf", outfit: "navigator", hat: "circlet", hair: "braid", hairColor: "flax", skin: "fair", eyes: "round", eye: "sea", beard: "none", dye: "navy", triangles: 8236 },
  { species: "cat", outfit: "smith", hat: "goggles", hair: "shaggy", hairColor: "ginger", skin: "tan", eyes: "round", eye: "green", beard: "none", dye: "green", triangles: 6912 },
  { species: "rabbit", outfit: "merchant", hat: "none", hair: "bob", hairColor: "milk", skin: "rose", eyes: "round", eye: "leather", beard: "none", dye: "red", triangles: 9080 },
];
const trianglesOf = ({ parts }: Figure) => parts.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? 0) / 3, 0);
// GitHub のドキュメントの見本の ID と、それに続く数。
const IDS = Array.from({ length: 200 }, (_, i) => String(583231 + i) as MemberId);

describe("住人の形", () => {
  test("見本の 4 人と、三角形の数が同じ", () => {
    expect(SAMPLE.map((look) => trianglesOf(build(look)))).toEqual(SAMPLE.map(({ triangles }) => triangles));
  });

  test("かぶり物も長い耳もない人は、決めた背の高さ（1.4 マス）になる", () => {
    const { top } = build({ ...SAMPLE[0]!, hat: "none", hair: "buzz" });
    expect(Math.abs(top - WORLD_SCALE.personTiles * VOXELS)).toBeLessThan(1);
  });
});

describe("姿の決め方", () => {
  test("同じ ID なら、毎回同じ姿になる", () => {
    for (const id of IDS) expect(lookOf(id)).toEqual(lookOf(id));
  });

  test("ID が違えば、衣装・種族・髪型がどれも出る", () => {
    const looks = IDS.map((id) => lookOf(id));
    expect(new Set(looks.map((look) => look.outfit)).size).toBe(4);
    expect(new Set(looks.map((look) => look.species)).size).toBe(5);
    expect(new Set(looks.map((look) => look.hair)).size).toBe(9);
  });

  test("衣装の色は、丸の色相に近い布の色にする", () => {
    expect([0, 30, 125, 200, 225, 265, 355].map(dyeOf)).toEqual(["red", "hide", "green", "sea", "navy", "plum", "red"]);
  });
});

describe("動き", () => {
  const legAt = (gait: Gait, t: number) => {
    const { joints } = build(SAMPLE[0]!);
    pose(joints, gait, t, 0);
    return joints.legL.rotation.x;
  };
  const times = Array.from({ length: 60 }, (_, i) => i / 60);

  test("歩くと足を前後に振り、待機では振らない", () => {
    const walk = times.map((t) => legAt("walk", t));
    expect(Math.max(...walk)).toBeGreaterThan(0.6);
    expect(Math.min(...walk)).toBeLessThan(-0.6);
    expect(Math.max(...times.map((t) => Math.abs(legAt("idle", t))))).toBeLessThan(0.1);
  });

  test("reach が 0 なら今の姿勢のまま、0.5 なら半分だけ近づく", () => {
    const { joints } = build(SAMPLE[0]!);
    pose(joints, "idle", 1, 0);
    const from = joints.legL.rotation.x, to = legAt("walk", 1.1);
    pose(joints, "walk", 1.1, 0, 0);
    expect(joints.legL.rotation.x).toBeCloseTo(from);
    pose(joints, "walk", 1.1, 0, 0.5);
    expect(joints.legL.rotation.x).toBeCloseTo((from + to) / 2);
  });
});
