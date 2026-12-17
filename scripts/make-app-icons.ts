import { mkdirSync, writeFileSync } from "node:fs";
import { type Rgb, png } from "./png.ts";

// ホーム画面に置くときの、仮のアイコン（client/public/icons/）を作る。広場の時計塔（client/src/plaza-view.ts）を、
// できあがった形で描く。絵は外から持ってこない。client/public/manifest.webmanifest と index.html が、この名前で指す。

const BACKGROUND: Rgb = [29, 34, 48];
const STONE: Rgb = [216, 180, 122];
const MORTAR: Rgb = [90, 70, 50];
const CLOCK: Rgb = [245, 240, 230];
const PLAZA: Rgb = [205, 191, 164];

// 絵は、幅と高さが 100 の四角の上で描く（x は真ん中が 0、y は上が 0）。時計塔の大きさは、町の時計塔と同じ割合。
const BLOCK_H = 14;
const BASE_W = 56;
const NARROWING = 4;
const STAGES = 5;
const CLOCK_R = 9;
const BASE_Y = 90;
const LINE = 1.2;
const CLOCK_Y = BASE_Y - STAGES * BLOCK_H - CLOCK_R;

// 描くアイコン。art は、絵の四角がアイコンの幅の何割を占めるか。maskable は、端末が丸や角丸に切り抜いても欠けないよう、
// 真ん中の安全な円（直径 8 割）に収める。
const ICONS = [
  { file: "icon-192.png", size: 192, art: 0.78 },
  { file: "icon-512.png", size: 512, art: 0.78 },
  { file: "maskable-512.png", size: 512, art: 0.6 },
  // iPhone の「ホーム画面に追加」が使う。iOS が角を丸めるので、透明な部分を作らない。
  { file: "apple-touch-icon.png", size: 180, art: 0.78 },
] as const;
// 1 px の色を、縦横 4 つずつの点の平均で決め、ふちを滑らかにする。
const SAMPLES = 4;

const inRect = (x: number, y: number, left: number, top: number, width: number, height: number) =>
  x >= left && x < left + width && y >= top && y < top + height;

// 点 (x, y) から、線分 (ax, ay)-(bx, by) までの距離。
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

// 絵の上の点の色。下に石畳、その上に 5 段の積み木、てっぺんに時計。
function artAt(x: number, y: number): Rgb {
  const clock = Math.hypot(x, y - CLOCK_Y);
  if (clock <= CLOCK_R) {
    const hands = Math.min(toSegment(x, y, 0, CLOCK_Y, 0, CLOCK_Y - CLOCK_R + 3), toSegment(x, y, 0, CLOCK_Y, CLOCK_R - 4, CLOCK_Y));
    return clock > CLOCK_R - LINE * 1.5 || hands <= LINE * 0.8 ? MORTAR : CLOCK;
  }
  for (let i = 0; i < STAGES; i++) {
    const width = BASE_W - NARROWING * i;
    const [left, top, height] = [-width / 2, BASE_Y - (i + 1) * BLOCK_H, BLOCK_H - 1];
    if (!inRect(x, y, left, top, width, height)) continue;
    const edge = x < left + LINE || x >= left + width - LINE || y < top + LINE || y >= top + height - LINE;
    return edge ? MORTAR : STONE;
  }
  if (inRect(x, y, -40, BASE_Y, 80, 6)) return PLAZA;
  return BACKGROUND;
}

function icon(size: number, art: number): Buffer {
  const scale = (size * art) / 100;
  return png(size, size, (px, py) => {
    const sum = [0, 0, 0];
    for (let sy = 0; sy < SAMPLES; sy++) {
      for (let sx = 0; sx < SAMPLES; sx++) {
        const x = (px + (sx + 0.5) / SAMPLES - size / 2) / scale;
        const y = (py + (sy + 0.5) / SAMPLES - size / 2) / scale + 50;
        artAt(x, y).forEach((channel, i) => {
          sum[i] = (sum[i] ?? 0) + channel;
        });
      }
    }
    const [r = 0, g = 0, b = 0] = sum.map((channel) => Math.round(channel / SAMPLES ** 2));
    return [r, g, b];
  });
}

const dir = new URL("../client/public/icons/", import.meta.url);
mkdirSync(dir, { recursive: true });
for (const { file, size, art } of ICONS) writeFileSync(new URL(file, dir), icon(size, art));
console.log(`client/public/icons/ に ${ICONS.map((i) => i.file).join("・")} を書いた`);
