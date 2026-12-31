import { BufferGeometry, type Group, Mesh } from "three";
import { describe, expect, test } from "vitest";
import { Grid, color, createMaterials, lamps, solidify } from "./grid";
import { sides, walls, win } from "./kit";
import { lamp, sign, tree } from "./pieces";

const materials = createMaterials();
const OUT = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

// 格子を総当たりして、となりが空いている面（"ボクセルの場所|向き"）を集める。地面に着く底は描かないので除く。
function openFaces(g: Grid): Set<string> {
  const [x0, y0, z0] = g.min, [w, h, d] = g.size, faces = new Set<string>();
  for (let y = y0; y < y0 + h; y++) for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) {
    if (!g.get(x, y, z)) continue;
    for (const [a, b, c] of OUT) if (!g.get(x + a, y + b, z + c) && !(b < 0 && y === y0)) faces.add(`${x},${y},${z}|${a},${b},${c}`);
  }
  return faces;
}
// 形の四角を 1 ボクセルごとの面にばらす。同じ面が 2 回出たら、重なっているので落とす。
function drawnFaces(group: Group): Set<string> {
  const faces = new Set<string>();
  for (const mesh of group.children) {
    if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof BufferGeometry)) return expect.fail("Mesh でないものが入っている");
    const pos = mesh.geometry.getAttribute("position"), nor = mesh.geometry.getAttribute("normal");
    for (let i = 0; i < pos.count; i += 4) {
      const at = [0, 1, 2, 3].map(k => [pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k)] as const);
      const n = [nor.getX(i), nor.getY(i), nor.getZ(i)] as const;
      const lo = [0, 1, 2].map(a => Math.min(...at.map(p => p[a]!))), hi = [0, 1, 2].map(a => Math.max(...at.map(p => p[a]!)));
      // 面に垂直な軸では、面のすぐ内側のボクセル
      const from = lo.map((v, a) => (n[a]! > 0 ? v - 1 : v)), to = hi.map((v, a) => (n[a]! < 0 ? v : v - 1));
      for (let y = from[1]!; y <= to[1]!; y++) for (let z = from[2]!; z <= to[2]!; z++) for (let x = from[0]!; x <= to[0]!; x++) {
        const key = `${x},${y},${z}|${n.join(",")}`;
        expect(faces.has(key), `重なった面 ${key}`).toBe(false);
        faces.add(key);
      }
    }
  }
  return faces;
}

describe("solidify", () => {
  test("となり合う 2 つのボクセルは、間の面と底を描かず、同じ色の面を 1 枚にまとめる", () => {
    const o = solidify(new Grid(0, 0, 0, 1, 0, 0).box(0, 0, 0, 1, 0, 0, "lime:2"), materials);
    expect(o.faces).toBe(5);
    expect(drawnFaces(o)).toEqual(new Set(["0,0,0|0,1,0", "1,0,0|0,1,0", "1,0,0|1,0,0", "0,0,0|-1,0,0", "0,0,0|0,0,1", "1,0,0|0,0,1", "0,0,0|0,0,-1", "1,0,0|0,0,-1"]));
  });

  test("塗り方が違うボクセルの間の面も描かない", () => {
    const o = solidify(new Grid(0, 0, 0, 2, 0, 0).set(0, 0, 0, "lime:2").set(1, 0, 0, "glow:2").set(2, 0, 0, "pane:2"), materials);
    expect(o.children.length).toBe(3);
    expect(drawnFaces(o).size).toBe(4 + 3 + 4);
  });

  test.each([
    ["街灯", () => lamp()],
    ["道しるべ", () => sign()],
    ["木", () => tree(1)],
    ["窓のある壁", () => {
      const b = { x0: -20, x1: 19, z0: -20, z1: 19 }, g = walls(new Grid(-30, 0, -30, 30, 50, 30), b, 0, 40);
      for (const f of sides(g, b)) win(f, 0, 14, { shut: "sage", box: true });
      return g;
    }],
  ])("描くのは、となりが空いている面だけで、抜けも重なりもない: %s", (_, build) => {
    const g = build();
    expect(drawnFaces(solidify(g, materials))).toEqual(openFaces(g));
  });

  test("空の格子は、中身のない形になる", () => {
    const o = solidify(new Grid(0, 0, 0, 3, 3, 3), materials);
    expect([o.faces, o.children.length]).toEqual([0, 0]);
  });
});

describe("町と部屋で混ざらない", () => {
  test("窓の灯りの明るさは、渡した材質だけが変わる", () => {
    const town = createMaterials(), room = createMaterials();
    lamps(town, 1.15);
    expect(town.pane.emissiveIntensity).toBe(1.15);
    expect(room.pane.emissiveIntensity).toBe(0);
    const o = solidify(new Grid(0, 0, 0, 0, 0, 0).set(0, 0, 0, "pane:2"), room);
    expect((o.children[0] as Mesh).material).toBe(room.pane);
  });

  test("もらった色を書き換えても、次にもらう色は変わらない", () => {
    const before = color("red:2").getHexString();
    color("red:2").set(0x000000);
    expect(color("red:2").getHexString()).toBe(before);
  });
});

test("色の名前が違えば、名前を出して止まる", () => {
  expect(() => color("nothing:1")).toThrow("nothing:1");
  expect(() => color("lime")).toThrow("lime");
  expect(() => color("lime:")).toThrow("lime:");
  expect(() => color("lime:1:2")).toThrow("lime:1:2");
});

test("継ぎ目を落として頂点を共有しても、残った三角形の位置・向き・陰は変わらない", () => {
  const grid = new Grid(-2, 0, 10, 2, 2, 14).box(-2, 0, 10, 2, 0, 14, "lime:2").set(0, 1, 12, "stone:2");
  const plain = (solidify(grid, materials).children[0] as Mesh).geometry.toNonIndexed();
  const cut = (solidify(grid, materials, (x, z, nx) => x === 3 && z >= 10 && nx > 0).children[0] as Mesh).geometry;
  const drawn = cut.toNonIndexed(), p = plain.getAttribute("position");
  expect(drawn.getAttribute("position").count).toBe(p.count - 6);
  expect(cut.getAttribute("position").count).toBeLessThan((p.count - 6) * 4 / 6);
  for (const name of ["position", "normal", "color"]) {
    const kept = Array.from(plain.getAttribute(name).array).filter((_, i) => {
      const v = Math.floor(i / 3);
      return p.getX(v) !== 3 || plain.getAttribute("normal").getX(v) <= 0;
    });
    expect(Array.from(drawn.getAttribute(name).array)).toEqual(kept);
  }
});

test("横に続く上面のうち、先頭の 1 ボクセルだけを除く", () => {
  const grid = new Grid(0, 0, 0, 2, 0, 0).box(0, 0, 0, 2, 0, 0, "stone:2");
  const group = solidify(grid, materials, (x, _, __, ny) => ny > 0 && x === 0);
  expect(group.faces).toBe(5);
});
