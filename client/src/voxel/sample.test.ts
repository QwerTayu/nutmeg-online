import { MATERIAL_RAMPS, PALETTE } from "@nutmeg/shared";
import { BufferGeometry, type Group, InstancedMesh, Matrix4, Mesh } from "three";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as grid from "./grid";
import * as ground from "./ground";
import * as kit from "./kit";
import * as news from "./news";
import * as pieces from "./pieces";

// 写した関数が、見本（docs/design/voxel/src/）の JavaScript と同じ形を作るかを、同じ入力で両方を動かして比べる。
// 見本を変えて、ここが通らなくなったら、client/src/voxel/ にも同じ変更を写す。
const files = import.meta.glob("../../../docs/design/voxel/src/{grid,pieces,kit,ground,news}.js", { eager: true });
const load = (name: string) => files[`../../../docs/design/voxel/src/${name}.js`];
type Parts = { grid: typeof grid; pieces: typeof pieces; kit: typeof kit; ground: typeof ground; news: typeof news };
const ours: Parts = { grid, pieces, kit, ground, news };
const sample = { grid: load("grid"), pieces: load("pieces"), kit: load("kit"), ground: load("ground"), news: load("news") } as Parts;
const materials = grid.createMaterials();

// 2 つの数の並びが、初めて食い違うところ。同じなら -1。大きな配列を toEqual で比べると遅いので、自分で比べる。
function firstDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}
function geometries(group: Group): BufferGeometry[] {
  return group.children.map(c => (c instanceof Mesh && c.geometry instanceof BufferGeometry ? c.geometry : expect.fail("Mesh でないものが入っている")));
}
// 同じ格子（ボクセルの場所と色）か。
function expectSameGrid(a: grid.Grid, b: grid.Grid): void {
  expect(a.min).toEqual(b.min);
  expect(a.size).toEqual(b.size);
  expect(a.names).toEqual(b.names);
  expect(firstDifference(a.data, b.data)).toBe(-1);
  expect(a.data.some(id => id !== 0)).toBe(true);
}
// 同じ面（数・頂点の場所・向き・色）になるか。
function expectSameShape(a: grid.Grid, b: grid.Grid): void {
  const mine = grid.solidify(a, materials), theirs = sample.grid.solidify(b, materials);
  expect(mine.faces).toBe(theirs.faces);
  expect(mine.faces).toBeGreaterThan(0);
  const g = geometries(mine), h = geometries(theirs);
  expect(g.length).toBe(h.length);
  g.forEach((geo, i) => {
    for (const name of ["position", "normal", "color"]) expect(firstDifference(geo.getAttribute(name).array, h[i]!.getAttribute(name).array), name).toBe(-1);
    expect(firstDifference(geo.getIndex()!.array, h[i]!.getIndex()!.array)).toBe(-1);
  });
  mine.children.forEach((c, i) => {
    expect(c.castShadow).toBe(theirs.children[i]!.castShadow);
    expect(c.receiveShadow).toBe(theirs.children[i]!.receiveShadow);
  });
}
function expectSame(build: (parts: Parts) => grid.Grid): void {
  const a = build(ours), b = build(sample);
  expectSameGrid(a, b);
  expectSameShape(a, b);
}

test("色は、どの素材のどの段も見本と同じ", () => {
  for (const name of Object.keys(MATERIAL_RAMPS)) for (let level = 0; level <= 3; level += 0.25) {
    const a = grid.color(`${name}:${level}`), b = sample.grid.color(`${name}:${level}`);
    expect([a.r, a.g, a.b], `${name}:${level}`).toEqual([b.r, b.g, b.b]);
  }
});

describe("pieces", () => {
  test.each([0, 4, 5])("鐘楼の %i 段", stage => expectSame(p => p.pieces.belfry(stage)));
  test.each([1, 2, 3])("鐘楼の %i 段は南の扉だけが見本と違う", stage => {
    const a = pieces.belfry(stage), b = sample.pieces.belfry(stage);
    expect(a.names[a.get(0, 15, 22)]).toMatch(/^stone:/);
    // 見本の扉と枠を除いたすべてのボクセルを色で比べる。扉の有無で色の登録順が違う。
    for (let i = 0; i < a.data.length; i++) {
      if (a.names[a.data[i]!] === b.names[b.data[i]!]) continue;
      const x = i % a.size[0] + a.min[0], z = Math.floor(i / a.size[0]) % a.size[2] + a.min[2];
      const y = Math.floor(i / (a.size[0] * a.size[2])) + a.min[1];
      if (x < -10 || x >= 10 || y < 8 || y > 35 || z < 19 || z > 23) expect.fail(`扉の外が違う: ${x},${y},${z}`);
    }
  });
  test("掲示板", () => expectSame(p => p.pieces.board()));
  test.each([0, 1, 4])("木 %i", seed => expectSame(p => p.pieces.tree(seed)));
  test("糸杉", () => expectSame(p => p.pieces.cypress()));
  test("生け垣", () => {
    expectSame(p => p.pieces.hedge());
    expectSame(p => p.pieces.hedge(46, 3));
  });
  test("街灯", () => expectSame(p => p.pieces.lamp()));
  test("道しるべ", () => expectSame(p => p.pieces.sign()));
  test.each([0, 1, 2, 3])("花 %i", seed => expectSame(p => p.pieces.flowers(seed)));
  test.each([0, 1])("岩 %i", seed => expectSame(p => p.pieces.rock(seed)));
});

describe("kit", () => {
  const block = { x0: -30, x1: 29, z0: -26, z1: 25 };
  const blank = (p: Parts) => new p.grid.Grid(-60, 0, -60, 60, 130, 60);
  test.each([
    ["漆喰", { mat: "rose", seed: 3, courses: [44] }],
    ["石積み", { mat: "lime", seed: 13, plinth: 0, t: 8 }],
    ["隅石なし", { mat: "mist", seed: 5, quoin: false, plinth: 6 }],
    ["塗りを渡す", { mat: "lime", plinth: 0, paint: (u: number, y: number) => ((u + y) % 7 === 0 ? null : "rose:1.5") }],
  ])("壁: %s", (_, options) => expectSame(p => p.kit.walls(blank(p), block, 0, 60, options)));

  test("4 つの面の窓・扉・列柱廊・日よけ・灯り・看板・手すり", () => expectSame(p => {
    const g = p.kit.walls(blank(p), block, 0, 90, { mat: "ochre", seed: 2 });
    const [S, N, E, W] = p.kit.sides(g, block) as [kit.Side, kit.Side, kit.Side, kit.Side];
    p.kit.door(S, -14);
    p.kit.door(S, 14, { w: 22, h: 42, kind: "point", steps: 3, mat: "sea" });
    p.kit.win(S, -14, 54, { shut: "sage", box: true });
    p.kit.win(S, 14, 54, { w: 13, h: 27, kind: "point", balcony: true });
    p.kit.awning(S, -26, -2, 46, 11, ["red:2", "cream:3"]);
    p.kit.lantern(S, 0, 26);
    p.kit.hanging(S, 28, 34, ["............", "..ww..bb....", ".gggggggrr.."]);
    p.kit.arcade(N, -28, 27, 0, 3, { h: 34, depth: 4 });
    p.kit.arcade(N, -28, 27, 46, 5, { h: 26, kind: "point", pier: 4, inside: (u, y) => (y > 5 ? "leather:0.5" : u === 0 ? null : "lime:1.5") });
    p.kit.win(E, -12, 50, { shut: "navy", half: true, w: 9, h: 16 });
    p.kit.win(E, 12, 50, { kind: "flat", shut: "green", w: 14, h: 19 });
    p.kit.win(E, 0, 14, { dark: true });
    p.kit.opening(W, 0, 8, { w: 34, h: 23, kind: "flat", depth: 4, rim: 3, frame: "timber", inside: (u, y, wallU, wallY) => (u === 0 ? `pane:${y % 3}` : (wallU + wallY) % 5 ? "pane:1.75" : null) });
    p.kit.rail(W, -20, 19, 60, 6);
    W.box(-8.5, 70, 1, 8, 74, 3, (u, y, d) => `gold:${(u + y + d) & 1 ? 1 : 2}`).put(0, 80, 1, "red:2");
    return g;
  }));

  test("軒・屋根・煙突", () => {
    expectSame(p => {
      const g = blank(p);
      p.kit.cornice(g, block, 40);
      const flat = p.kit.hip(g, block, 43, { seed: 6, top: 5 });
      expect(flat).toEqual({ y: 53, x0: -21, x1: 20, z0: -17, z1: 16 });
      p.kit.chimney(g, 10, -20, 44, 90);
      return g;
    });
    expectSame(p => {
      const g = blank(p);
      p.kit.hip(g, { x0: -20, x1: 19, z0: -26, z1: 25 }, 20, { mat: "sea", out: 5, rise: 3, seed: 14 });
      return g;
    });
    for (const along of ["x", "z"] as const) expectSame(p => {
      const g = blank(p);
      const top = p.kit.gable(g, block, 20, { wall: "lime", along, seed: 25, out: 4 });
      g.box(0, top, 0, 1, top + 3, 1, "gold:2");
      return g;
    });
  });

  test("円い塔と丸屋根", () => expectSame(p => {
    const g = blank(p);
    p.kit.ring(g, 0, -4, 33, 4, 28, (u, y, face) => (face && p.kit.mod(u, 17) > 12 ? "pane:2" : y > 25 ? null : p.kit.lime(u, y, 3, 2)));
    p.kit.ring(g, 0, -4, 36, 28, 30, () => "lime:2.5", 8);
    p.kit.dome(g, 0, -5, 34, 31, 36);
    p.kit.dome(g, 0, -5, 7, 70, 8, "gold");
    return g;
  }));

  test("板と瓦の色", () => {
    for (let u = -30; u < 30; u++) for (let y = 0; y < 30; y++) {
      expect(kit.planks(u, y)).toBe(sample.kit.planks(u, y));
      expect(kit.tileOf("red", 4)(u, y)).toBe(sample.kit.tileOf("red", 4)(u, y));
    }
  });
});

describe("ground", () => {
  // どの種類も、ほかの種類と隣り合うように並べる
  const rows = ["ggrrssppp", "ghrsppkkk", "gghffpkww", "ggppkkwww", "rrgpffkkw"];
  test("地面", () => {
    expectSame(p => p.ground.ground(rows));
    expectSame(p => p.ground.ground(rows, { tufts: 0 }));
  });
  test("羅針盤", () => {
    for (const [cx, cz, R] of [[0, 0, 34], [552, 518, 58]] as const) {
      const a = ground.compass(cx, cz, R), b = sample.ground.compass(cx, cz, R);
      for (let z = cz - R - 8; z < cz + R + 8; z++) for (let x = cx - R - 8; x < cx + R + 8; x++) expect(a(x, z)).toBe(b(x, z));
    }
  });
});

test("many は、見本と同じ場所・向き・大きさに置く", () => {
  const at: grid.Placement[] = [[1, 2, 3], [-40, 0, 12.5, 1.2], [7, -9, 0, -2, 0.85]];
  const a = grid.many(grid.solidify(pieces.lamp(), materials), at), b = sample.grid.many(sample.grid.solidify(sample.pieces.lamp(), materials), at);
  expect(a.faces).toBe(b.faces);
  expect(a.children.length).toBe(2);
  a.children.forEach((c, i) => {
    const d = b.children[i];
    if (!(c instanceof InstancedMesh) || !(d instanceof InstancedMesh)) return expect.fail("InstancedMesh でない");
    expect(c.count).toBe(at.length);
    expect(firstDifference(c.instanceMatrix.array, d.instanceMatrix.array)).toBe(-1);
    expect([c.castShadow, c.receiveShadow, c.frustumCulled]).toEqual([d.castShadow, d.receiveShadow, d.frustumCulled]);
  });
  const m = new Matrix4();
  (a.children[0] as InstancedMesh).getMatrixAt(1, m);
  expect(m.elements.slice(12, 15)).toEqual([-40, 0, 12.5]);
});

describe("news", () => {
  afterEach(() => vi.unstubAllGlobals());
  // 描いた四角と文字を、順に書き留める canvas。
  function drawn(p: Parts, lines?: string[]) {
    const calls: unknown[][] = [], colors: string[] = [];
    const context = {
      font: "", fillStyle: "",
      fillRect: (...a: unknown[]) => { calls.push(["rect", ...a]); colors.push(context.fillStyle); },
      fillText: (...a: unknown[]) => { calls.push(["text", context.font, ...a]); colors.push(context.fillStyle); },
    };
    vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
    const mesh = p.news.news(lines), image = mesh.material.map!.image as { width: number; height: number };
    return { calls, colors, size: [image.width, image.height], at: mesh.position.toArray(), plane: mesh.geometry.parameters };
  }
  test("掲示板の文字の面は、見本と同じ四角と文字を、同じ順に描く", () => {
    const { colors, ...mine } = drawn(ours), { colors: theirs, ...rest } = drawn(sample);
    expect(mine).toEqual(rest);
    // 見本の色のうち、design-tokens にあるものは同じ色。ない 6 つ（板 4 枚・木目・継ぎ目）は、近い色に替えている。
    const known = new Set<string>(Object.values(PALETTE));
    expect(new Set(theirs.filter(c => !known.has(c))).size).toBe(6);
    theirs.forEach((c, i) => { if (known.has(c)) expect(colors[i]).toBe(c); });
  });
  test("渡した文字を描く", () => {
    expect(drawn(ours, ["octocat が港に着いた"]).calls).toContainEqual(["text", news.font(700, 38), "octocat が港に着いた", 62, 122]);
  });
});
