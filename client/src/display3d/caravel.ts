import { Grid, type Paint, hash, mod, q } from "../voxel/grid";
import { iron } from "../voxel/pieces";

// 新しい住人を運ぶ船。見本（docs/design/voxel/src/harbor.js の caravel）を写したもの。形を変えるときは、先に見本を直す。
// 舳先は +z、甲板の上の面は y = 20。

const wood = (u: number, y: number, s = 0): string => `timber:${mod(y, 4) === 0 ? 0.5 : q(1.4 + (hash(Math.floor((u + mod(y >> 2, 2) * 9) / 18), y >> 2, s) - 0.5) * 0.8)}`;
// 船体。z の向きに長い。L は長さの半分、W は幅の半分、H は深さ、sheer は舳先と艫の反り
type HullOptions = { sheer?: number; stripe?: string; deck?: boolean };
function hull(g: Grid, L: number, W: number, H: number, { sheer = 0, stripe = "sea:2", deck = true }: HullOptions = {}): void {
  for (let z = -L; z <= L; z++) {
    const t = z / L, bow = t > 0 ? 1 - t ** 2.6 : 1 - Math.abs(t) ** 5 * 0.45, top = H + Math.round(sheer * t * t);
    for (let y = 0; y <= top; y++) {
      const w = Math.max(0, W * bow * (0.5 + 0.5 * Math.min(1, (y + 2) / (H * 0.6)))), n = Math.round(w);
      if (n < 1) continue;
      for (const s of [-1, 1]) for (let k = 0; k < 2; k++) g.set(s > 0 ? n - 1 - k : -n + k, y, z, y >= top - 1 ? "timber:2.5" : y >= top - 5 && y < top - 1 ? stripe : wood(z + 200, y, s));
      if (y === 0 || (deck && y === H - 5)) for (let x = -n + 2; x < n - 2; x++) g.set(x, y, z, `deck:${mod(x, 4) === 0 ? 0.5 : 2}`);
      if (Math.abs(z) === L || n < 3) for (let x = -n; x < n; x++) g.set(x, y, z, y >= top - 1 ? "timber:2.5" : wood(x, y));
    }
  }
}
const mast = (g: Grid, x: number, z: number, y0: number, y1: number): Grid => g.box(x - 1, y0, z - 1, x + 1, y1, z + 1, (_, y) => (mod(y, 23) < 2 ? "rope:1.5" : "timber:1.75"));
// 三角の帆。帆桁を斜めに架け、風をはらませる
function lateen(g: Grid, x: number, z: number, y0: number, h: number, len: number, [a, b]: readonly [string, string], mark?: (u: number, v: number) => Paint): void {
  for (let i = 0; i <= len; i++) {
    const t = i / len, zz = z + Math.round((0.36 - t) * len), top = Math.round(y0 + h * (0.28 + 0.72 * t)), low = y0 + Math.round(t * 5);
    g.box(x + 1, top - 1, zz, x + 3, top + 1, zz, "timber:1.25");
    for (let y = low; y < top - 1; y++) {
      const belly = Math.round(Math.sin(((y - low) / (top - low)) * Math.PI) * Math.sin(t * Math.PI) * 3.4) * 3;
      const c = mark?.(i - len * 0.62, y - y0 - h * 0.32);
      g.box(x + 2 + belly, y, zz, x + 3 + belly, y, zz, c ?? (mod(Math.floor(i / 9), 2) ? a : b));
    }
  }
}

// 新しい住人を運ぶ船
export function caravel(): Grid {
  const g = new Grid(-32, 0, -78, 32, 170, 84);
  hull(g, 58, 21, 24, { sheer: 9, stripe: "sea:1.75" });
  // 船尾の船室
  g.box(-16, 19, -54, 15, 40, -26, (x, y, z) => (y === 40 ? "timber:2.5" : z === -26 && Math.abs(x) < 5 && y < 36 ? "timber:0.5" : x === -16 || x === 15 || z === -54 || z === -26 ? (y > 26 && y < 35 && mod(x + z, 9) > 2 && mod(x + z, 9) < 7 ? "pane:2" : wood(x + z, y, 2)) : null));
  for (let x = -18; x < 18; x++) for (const z of [-56, -25]) {
    g.set(x, 48, z, "gold:1.5");
    if (mod(x, 5) < 2) g.box(x, 41, z, x, 47, z, "timber:2");
  }
  for (let z = -56; z < -24; z++) for (const x of [-18, 17]) {
    g.set(x, 48, z, "gold:1.5");
    if (mod(z, 5) < 2) g.box(x, 41, z, x, 47, z, "timber:2");
  }
  mast(g, 0, 8, 19, 150);
  mast(g, 0, -40, 40, 110);
  const sun = (u: number, v: number): Paint => {
    const d = Math.hypot(u, v);
    return d < 8 ? "gold:2" : d < 14 && mod((Math.atan2(v, u) * 8) / Math.PI, 2) < 0.9 ? "red:2.5" : undefined;
  };
  lateen(g, 0, 8, 34, 104, 92, ["cream:2.25", "cream:2.75"], sun);
  lateen(g, 0, -40, 54, 52, 44, ["cream:2.25", "cream:2.75"]);
  for (let i = 0; i < 20; i++) for (let y = 0; y < 7 - (i >> 2); y++) g.set(0, 162 - y - Math.round(Math.sin(i / 3)), 8 - i, y & 2 ? "cream:3" : "red:2");
  g.box(0, 150, 8, 0, 164, 8, "timber:1.25");
  for (let i = 0; i < 24; i++) g.box(-1, 32 + (i >> 1), 56 + i, 0, 33 + (i >> 1), 56 + i, "timber:1.75");
  for (let i = 0; i < 44; i++) for (const s of [-1, 1]) g.set(Math.round(s * (17 - i * 0.36)), 26 + i * 2, 8 + s, "rope:0.75");
  g.box(-3, 41, -58, 2, 49, -57, (_, y) => (y === 41 || y === 49 ? iron : "glow:1.5"));
  g.box(-13, 19, 22, -4, 27, 31, (x, y, z) => (x === -13 || x === -4 || z === 22 || z === 31 || y === 27 ? "leather:2" : "leather:1")).box(5, 19, 26, 12, 25, 33, "hide:1.25");
  return g;
}
