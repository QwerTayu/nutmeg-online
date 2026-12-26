import { type MemberId, WORLD_SCALE } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { VOXELS } from "../view3d";
import { type Look, dyeOf, lookOf } from "./look";
import { type Gait, pose } from "./motion";
import { type Figure, build, painter, partsOf, shapes } from "./rig";
import { type Vox, cellOf } from "./vox";

// 見本（docs/design/voxel/src/outfits.js の CAST）の 4 人。triangles は、見本の rig.js で組み立てて数えた三角形の数。見本は、見えるボクセルの面 1 つを、三角形 2 つで描く。
const SAMPLE: readonly (Look & { triangles: number })[] = [
  { species: "human", outfit: "deckhand", hat: "cap", hair: "short", hairColor: "grizzle", skin: "deep", eyes: "round", eye: "leather", beard: "full", dye: "sea", triangles: 6584 },
  { species: "elf", outfit: "navigator", hat: "circlet", hair: "braid", hairColor: "flax", skin: "fair", eyes: "round", eye: "sea", beard: "none", dye: "navy", triangles: 8236 },
  { species: "cat", outfit: "smith", hat: "goggles", hair: "shaggy", hairColor: "ginger", skin: "tan", eyes: "round", eye: "green", beard: "none", dye: "green", triangles: 6912 },
  { species: "rabbit", outfit: "merchant", hat: "none", hair: "bob", hairColor: "milk", skin: "rose", eyes: "round", eye: "leather", beard: "none", dye: "red", triangles: 9080 },
];
const trianglesOf = ({ parts }: Figure) => parts.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? 0) / 3, 0);

// 組み立てた形を、ボクセルの面 1 つずつに分け直す。面の向きと真ん中と角の場所（ボクセルの座標）ごとの、角の色。
type Faces = Map<string, readonly number[]>;
// 場所は、ボクセルの角か真ん中（0.5 の倍数）にそろえる。0 と -0 は、同じ字にする。
const round = (values: readonly number[]) => values.map((value) => {
  if (Math.abs(value * 2 - Math.round(value * 2)) > 0.03) throw new Error(`面の場所 ${value} が、ボクセルの角にそろっていない`);
  return Math.round(value * 2) / 2 || 0;
}).join();
function unitFaces({ geometry }: Figure["parts"][number], vox: Vox, scale: number): Faces {
  const at = (name: string, i: number) => { const a = geometry.getAttribute(name); return [a.getX(i), a.getY(i), a.getZ(i)]; };
  const cells = [...vox.cells.keys()].map(cellOf), low = [0, 1, 2].map((axis) => Math.min(...cells.map((cell) => cell[axis]!)));
  const { min } = geometry.boundingBox!, corner = [min.x, min.y, min.z];
  const cellsOf = (i: number) => at("position", i).map((value, axis) => (value - corner[axis]!) / scale + low[axis]!);
  const faces: Faces = new Map();
  for (let quad = 0; quad < geometry.getAttribute("position").count; quad += 4) {
    const p = [0, 1, 3].map((k) => cellsOf(quad + k)), c = [0, 1, 2, 3].map((k) => at("color", quad + k));
    const side = (k: 1 | 2) => p[k]!.map((value, axis) => value - p[0]![axis]!), [u, v] = [side(1), side(2)];
    const wide = Math.round(Math.hypot(...u)), tall = Math.round(Math.hypot(...v));
    const color = (s: number, t: number) => c[0]!.map((_, e) => (c[0]![e]! * (1 - s) + c[1]![e]! * s) * (1 - t) + (c[3]![e]! * (1 - s) + c[2]![e]! * s) * t);
    const spot = (i: number, j: number) => round(p[0]!.map((value, axis) => value + (u[axis]! / wide) * i + (v[axis]! / tall) * j));
    for (let i = 0; i < wide; i++) for (let j = 0; j < tall; j++) {
      for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        const place = `${round(at("normal", quad))}|${spot(i + 0.5, j + 0.5)}|${spot(i + s, j + t)}`;
        if (faces.has(place)) throw new Error(`面が 2 枚重なっている: ${place}`);
        faces.set(place, color((i + s) / wide, (j + t) / tall));
      }
    }
  }
  return faces;
}
// 見える面を 1 つずつ、となりのボクセルから数えて作った答え。
function expectedFaces(look: Look, vox: Vox): Faces {
  const faces: Faces = new Map(), color = painter(look), cells = new Set([...vox.cells.keys()].map((key) => cellOf(key).join()));
  for (const [key, paint] of vox.cells) for (const axis of [0, 1, 2]) for (const way of [-1, 1]) {
    const cell = cellOf(key), solid = (...by: number[]) => cells.has(cell.map((value, k) => value + (k === axis ? way : 0) + by[k]!).join());
    if (solid(0, 0, 0)) continue;
    const others = [0, 1, 2].filter((k) => k !== axis), step = (k: number, by: number) => [0, 1, 2].map((e) => (e === others[k] ? by : 0));
    const c = color(paint), face = `${round([0, 1, 2].map((k) => (k === axis ? way : 0)))}|${round(cell.map((value, k) => value + (k === axis ? (way + 1) / 2 : 0.5)))}`;
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const [a, b] = [step(0, i), step(1, j)], beside = [solid(...a), solid(...b)], both = solid(...a.map((value, e) => value + b[e]!));
      const o = /^(white|iris)/.test(paint) ? 1 : beside[0] && beside[1] ? 0.5 : [1, 0.86, 0.7][Number(beside[0]) + Number(beside[1]) + Number(both)]!;
      faces.set(`${face}|${round(cell.map((value, k) => value + (1 + (k === axis ? way : a[k]! + b[k]!)) / 2))}`, [c.r * o, c.g * (o * 0.98 + 0.02 * o * o), c.b * (o + (1 - o) * 0.22)]);
    }
  }
  return faces;
}

// GitHub のドキュメントの見本の ID と、それに続く数。
const IDS = Array.from({ length: 200 }, (_, i) => String(583231 + i) as MemberId);

describe("住人の形", () => {
  test("見本の 4 人と、見える面が 1 ボクセルずつ同じで、色と陰も同じ。三角形は、まとめた分だけ少ない", () => {
    for (const look of SAMPLE) {
      const figure = build(look), voxels = new Map(partsOf(shapes(look)));
      let faces = 0;
      for (const part of figure.parts) {
        const vox = voxels.get(part.joint as Exclude<typeof part.joint, "hips">)!, drawn = unitFaces(part, vox, /^(fore|shin)/.test(part.joint) ? 0.975 : 1);
        const expected = expectedFaces(look, vox);
        expect([...drawn.keys()].sort(), part.joint).toEqual([...expected.keys()].sort());
        const apart = [...drawn].map(([place, color]) => Math.max(...color.map((value, e) => Math.abs(value - expected.get(place)![e]!))));
        expect(Math.max(...apart), part.joint).toBeLessThan(1e-4);
        faces += drawn.size / 4;
      }
      expect(faces * 2).toBe(look.triangles);
      expect(trianglesOf(figure)).toBeLessThan(look.triangles * 0.4);
    }
  });

  test("帽子に刺さった耳の、帽子と重なる面は、2 つの部品で頂点がそろう（ずれると、2 つの色がまだらに混ざる）", () => {
    // 四角 1 枚の、向きと、角の場所（x・y・z の順にそろえる）。
    const quads = ({ geometry }: Figure["parts"][number]) => {
      const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal");
      return Array.from({ length: p.count / 4 }, (_, i) => ({
        axis: [n.getX(i * 4), n.getY(i * 4), n.getZ(i * 4)].map(Math.round),
        corners: [0, 1, 2, 3].map((k) => [p.getX(i * 4 + k), p.getY(i * 4 + k), p.getZ(i * 4 + k)]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!),
      }));
    };
    let together = 0;
    for (const id of IDS.slice(0, 50)) {
      const { parts } = build(lookOf(id)), head = quads(parts.find(({ joint }) => joint === "head")!);
      for (const part of parts) if (part.joint === "earL" || part.joint === "earR") for (const ear of quads(part)) for (const other of head) {
        if (ear.axis.join() !== other.axis.join()) continue;
        const flat = ear.axis.findIndex((value) => value !== 0), [a, b] = [ear.corners, other.corners];
        const crossing = [0, 1, 2].every((e) => (e === flat ? a[0]![e] === b[0]![e] : a[0]![e]! < b[3]![e]! - 0.1 && b[0]![e]! < a[3]![e]! - 0.1));
        if (!crossing) continue;
        expect(a).toEqual(b);
        together++;
      }
    }
    expect(together).toBeGreaterThan(20);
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
