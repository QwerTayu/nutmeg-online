import { Grid, hash, mod } from "../voxel/grid";
import { arcade, awning, cornice, door, gable, hip, side, walls, win } from "../voxel/kit";
import { box } from "./buildings";

// 見本（PR #11 の buildings.js）を写したもの。区画の中に軒と日よけが収まるように壁を浅くする。
export function market(): Grid {
  const g = new Grid(-115, 0, -46, 114, 132, 45),
    b = box(-112, 111, -41, 29);
  walls(g, b, 0, 74, { mat: "ochre", seed: 21, courses: [44], t: 7 });
  const S = side(g, b, "S"),
    C = [
      ["red:2", "cream:3"],
      ["sea:2", "cream:3"],
      ["gold:2", "cream:3"],
      ["green:2", "cream:3"],
    ] as const;
  arcade(S, -110, 109, 0, 8, { h: 33, depth: 6 });
  for (let i = 0; i < 8; i++) {
    const u = -96 + i * 27.5,
      x = Math.round(u);
    win(S, x, 51, { w: 10, h: 17, kind: "point", shut: i % 2 ? "green" : "sea", box: i % 3 === 1 });
    if (i % 2 === 0) {
      awning(S, x - 12, x + 12, 41, 15, C[i / 2]!);
      // 台と品物
      S.box(x - 11, 0, 5, x + 10, 10, 14, (a, y) => (y > 8 ? "timber:2.25" : mod(a, 5) === 0 ? "timber:0.5" : "timber:1.25"));
      for (let k = 0; k < 4; k++) {
        const c = ["red:3", "gold:2", "green:3", "hide:2", "sea:3", "plum:1"][(i + k) % 6];
        S.box(x - 10 + k * 5, 11, 7, x - 7 + k * 5, 11, 12, "rope:1");
        for (let m = 0; m < 9; m++) if (hash(m, k, i) > 0.25) S.put(x - 10 + k * 5 + (m % 3), 12 + (m > 6 ? 1 : 0), 8 + Math.floor(m / 3), c);
      }
    }
  }
  // 南の左から 4 番目のアーチ（売り台の間）が入口。
  door(S, -14, { w: 18, h: 32 });
  for (const s of ["E", "W"] as const) {
    const f = side(g, b, s);
    for (const u of [-24, 0, 24]) win(f, u - 4, 51, { kind: "point", shut: "sea" });
    door(f, -4, { w: 20, h: 34, steps: 0 });
  }
  const N = side(g, b, "N");
  for (let i = 0; i < 8; i++) {
    win(N, -96 + i * 27, 51, { kind: "point", shut: "sea" });
    win(N, -96 + i * 27, 14, { dark: i % 3 === 0 });
  }
  cornice(g, b, 73);
  hip(g, b, 76, { out: 3, seed: 22 });
  // 真ん中の破風と、天秤の紋
  const p = box(-20, 19, 10, 38);
  walls(g, p, 76, 92, { mat: "lime", seed: 24, plinth: 0 });
  gable(g, p, 94, { wall: "lime", along: "z", seed: 25 });
  const P = side(g, p, "S");
  ["....gg....", "gggggggggg", "g...gg...g", "g...gg...g", "ggg.gg.ggg", ".g..gg..g.", "....gg....", "..gggggg.."].forEach((r, y) =>
    [...r].forEach((c, x) => c === "g" && P.box(-10 + x * 2, 94 - y * 2, 1, -9 + x * 2, 95 - y * 2, 1, "gold:2")),
  );
  return g;
}
