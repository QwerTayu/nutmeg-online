import { Grid } from "../voxel/grid";
import { cornice, dome, door, gable, hip, lantern, lime, mod, ring, side, walls, win } from "../voxel/kit";
import { box, pot } from "./buildings";

// 見本（PR #11 の buildings.js）を写したもの。玄関は南の扉のマスに合わせて右へ寄せ、石段を区画内に収める。
export function library(): Grid {
  const g = new Grid(-74, 0, -72, 74, 178, 84), b = box(-60, 59, -58, 48), p = box(-14, 37, 49, 61);
  walls(g, b, 0, 72, { mat: "sage", seed: 31, courses: [14] });
  cornice(g, b, 71);
  hip(g, b, 74, { seed: 32, top: 9 });
  g.box(-46, 88, -46, 45, 93, 36, (x, y) => `lime:${y === 93 ? 2.75 : 1.75}`);
  ring(g, 0, -4, 33, 94, 118, (u, y, face) => (face && mod(u, 17) > 4 && mod(u, 17) < 13 && y > 97 && y < 113 ? (mod(u, 17) === 8 || y === 105 ? "timber:1" : "pane:2") : y > 115 ? "lime:2.75" : lime(u, y, 3, 2)));
  ring(g, 0, -4, 36, 118, 120, () => "lime:2.5", 8);
  dome(g, 0, -5, 34, 121, 36);
  ring(g, 0, -5, 6, 156, 164, (u, y) => (y === 164 ? "lime:2.75" : mod(u, 6) < 3 ? "lime:2" : "pane:2"), 6);
  dome(g, 0, -5, 7, 165, 8);
  g.box(-1, 172, -6, 0, 177, -5, "gold:2");
  walls(g, p, 0, 62, { mat: "lime", seed: 34, plinth: 6, t: 6 });
  gable(g, p, 63, { wall: "lime", along: "z", seed: 35 });
  const P = side(g, p, "S");
  door(P, 12, { w: 22, h: 42, kind: "point", steps: 2 });
  lantern(P, -6, 24);
  lantern(P, 30, 24);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) P.put(7 + i, 52 + j, 1, i === 4 ? "leather:1" : j === 0 || j === 6 ? "leather:2" : "cream:3");
  for (const s of ["S", "N", "E", "W"] as const) {
    const f = side(g, b, s);
    if (s === "E") {
      door(f, -12, { w: 22, h: 42, kind: "point", steps: 2 });
      for (const u of [-30, 6]) lantern(f, u, 24);
      for (let d = 1; d <= 9; d++) {
        const y = 53 - (d >> 1);
        f.box(-33, y, d, 8, y + 1, d, d === 9 ? "gold:2" : "sea:2");
      }
      for (const u of [-46, 20, 39]) win(f, u, 24, { w: 14, h: 38, kind: "point" });
      continue;
    }
    for (const u of s === "S" ? [-43, 48] : [-42, -14, 14, 42]) win(f, u + (s === "W" ? -5 : 0), 24, { w: 14, h: 38, kind: "point" });
  }
  pot(g, -40, 58, "violet:2");
  pot(g, 48, 58, "violet:2");
  return g;
}
