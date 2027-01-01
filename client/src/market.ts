import type Phaser from "phaser";
import { MATERIAL_RAMPS } from "@nutmeg/shared";

// 見本（PR #11 の buildings.js と halls.js）の市場。1 マスを 16 画素で描く。
const color = (name: keyof typeof MATERIAL_RAMPS, level = 2) => Number.parseInt(MATERIAL_RAMPS[name][level]!.slice(1), 16);
const wood = color("timber"), dark = color("timber", 0), gold = color("gold"), cream = color("cream", 3);
const red = color("red"), sea = color("sea"), green = color("green"), lime = color("lime");
type Rect = (x: number, y: number, w: number, h: number, c: number) => void;

export function drawMarket(scene: Phaser.Scene, x: number, y: number, inside: boolean): void {
  const g = scene.add.graphics({ x, y }).setScale(2);
  const rect: Rect = (u, v, w, h, c) => { g.fillStyle(c).fillRect(u, v, w, h); };
  if (inside) interior(rect);
  else exterior(rect);
}

function stall(rect: Rect, x: number, y: number, width: number, accent: number): void {
  rect(x, y, width, 21, dark);
  rect(x + 1, y + 15, width - 2, 5, wood);
  rect(x, y + 14, width, 2, color("timber", 3));
  for (let i = 0; i < width; i += 4) rect(x + i, y, 4, 7 + (i % 8 ? 0 : 1), i % 8 ? cream : accent);
  for (let i = 0; i < width / 4 - 1; i++) rect(x + 2 + i * 4, y + 11 - i % 2, 3, 3 + i % 2, [gold, green, red, cream, sea][i % 5]!);
}

function scales(rect: Rect, x: number, y: number, r: number): void {
  rect(x - 1, y, 2, r + 4, gold);
  rect(x - r, y + 2, 2 * r, 2, gold);
  rect(x - 4, y + r + 4, 8, 2, gold);
  for (const sign of [-1, 1]) {
    rect(x + sign * r, y + 3, 1, r - 2, gold);
    rect(x + sign * r - 3, y + r, 7, 2, gold);
  }
}

function exterior(rect: Rect): void {
  rect(0, 0, 160, 64, color("ochre"));
  rect(0, 0, 160, 18, red);
  for (let y = 2; y < 18; y += 4) rect(0, y, 160, 1, color("red", 1));
  rect(0, 18, 160, 2, lime);
  rect(0, 38, 160, 2, lime);
  for (let i = 0; i < 8; i++) {
    const x = 10 + 20 * i;
    rect(x - 7, 24, 14, 10, i % 2 ? green : sea);
    rect(x - 4, 22, 8, 13, dark);
    rect(x - 2, 24, 4, 9, color("sea", 3));
    rect(x - 6, 35, 12, 2, lime);
  }
  for (const [x, width, accent] of [[0, 16, red], [36, 24, sea], [84, 24, gold], [132, 28, green]] as const)
    stall(rect, x, 43, width, accent);
  for (const x of [24, 72, 120]) {
    rect(x - 6, 42, 12, 22, dark);
    rect(x - 8, 45, 16, 19, dark);
    for (const dx of [-8, 4]) {
      rect(x + dx, 46, 4, 16, wood);
      rect(x + dx + 1, 54, 2, 2, gold);
    }
    rect(x - 8, 62, 16, 2, cream);
  }
  rect(67, 2, 26, 17, dark);
  scales(rect, 80, 3, 8);
}

function interior(rect: Rect): void {
  rect(0, 0, 256, 144, color("lime", 1));
  for (let y = 1; y < 9; y++) for (let x = 0; x < 16; x++)
    rect(x * 16, y * 16, 15, 15, (x + y) % 2 ? color("rope") : lime);
  rect(0, 0, 256, 16, color("ochre"));
  rect(0, 13, 256, 3, red);
  rect(90, 0, 76, 16, wood);
  rect(92, 2, 72, 12, color("board", 1));
  for (const [x, c] of [[26, red], [66, green], [190, sea], [230, color("plum")]] as const) stall(rect, x - 18, 19, 36, c);
  for (const x of [87, 169]) {
    rect(x - 5, 16, 10, 13, cream);
    rect(x - 7, 27, 14, 3, gold);
  }
  rect(112, 32, 32, 15, red);
  rect(112, 32, 32, 6, wood);
  rect(125, 34, 7, 3, cream);
  for (let y = -26; y < 26; y++) {
    const w = Math.round(Math.sqrt(26 ** 2 - (y + 0.5) ** 2));
    rect(128 - w, 94 + y, w * 2, 1, red);
    if (w > 3) rect(131 - w, 94 + y, w * 2 - 6, 1, color("stone", 1));
  }
  scales(rect, 128, 79, 18);
  // 左下だけは、となりを歩けるように 2 マスの幅に収める。
  for (const [x, y, c, n] of [[37, 78, green, 3], [32, 120, red, 2], [219, 78, sea, 3], [219, 120, red, 3]] as const) {
    const half = n === 3 ? 22 : 16;
    rect(x - half, y - 12, half * 2, 24, gold);
    rect(x - half + 1, y - 11, half * 2 - 2, 22, c);
    for (let i = 0; i < n; i++) {
      rect(x - half + 6 + i * 11, y - 7 + i % 2, 10, 14, i % 2 ? wood : cream);
      rect(x - half + 10 + i * 11, y - 7 + i % 2, 2, 14, dark);
    }
  }
  for (const x of [64, 128, 176]) {
    rect(x, 128, 16, 16, red);
    rect(x, 142, 16, 2, gold);
  }
}
