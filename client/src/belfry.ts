import { belfryLevel, MATERIAL_RAMPS } from "@nutmeg/shared";
import type Phaser from "phaser";

// 図書館と同じく 1 マス 16 ドット。段を上がるほど板に光が当たる。
export function drawBelfry(scene: Phaser.Scene, x: number, y: number) {
  const g = scene.add.graphics({ x, y }).setScale(2);
  const rect = (u: number, v: number, w: number, h: number, ink: string, alpha = 1) =>
    g.fillStyle(parseInt(ink.slice(1), 16), alpha).fillRect(u, v, w, h);
  const { stone, timber, gold, bronze, steel, cream, rope, red, sea } = MATERIAL_RAMPS;
  rect(0, 0, 144, 160, stone[0]);
  for (let j = 0; j < 20; j++) for (let i = 0; i < 9; i++)
    rect(i * 16, j * 8, 15, 7, stone[j < 2 ? 2 : 1]);
  for (const u of [16, 56, 96]) {
    rect(u, 1, 12, 14, stone[0]);
    rect(u + 1, 2, 10, 12, sea[3]);
    rect(u + 5, 2, 2, 12, cream[3]);
    rect(u, 7, 12, 1, cream[3]);
  }
  // 入口、左の階段、奥の階段。
  for (let j = 0; j < 8; j++) rect(0, 128 + 4 * j, 80, 3, timber[1]);
  for (let i = 0; i < 9; i++) {
    const tread = (u: number, v: number, w: number, h: number, level: number) => {
      rect(u, v, w, h, timber[0]);
      rect(u, v, w, h, timber[3], 0.24 + level / 100);
      rect(u, v + h - 2, w, 2, timber[1]);
      rect(u, v, 1, h, timber[0]);
    };
    if (i >= 3 && i < 8) tread(0, i * 16, 32, 16, belfryLevel(0, i));
    tread(i * 16, 16, 16, 32, belfryLevel(i, 1));
  }
  rect(30, 46, 114, 3, timber[0]);
  rect(30, 46, 3, 82, timber[0]);
  for (let i = 2; i < 9; i++) {
    rect(i * 16 - 2, 45, 4, 4, gold[2]);
    if (i > 2) rect(29, i * 16 - 2, 4, 4, gold[2]);
  }
  for (const [u, v] of [[72, 144], [136, 16]] as const) {
    rect(u - 8, v, 16, 16, red[1]);
    rect(u - 7, v + 1, 14, 1, gold[2]);
    rect(u - 7, v + 14, 14, 1, gold[2]);
  }
  rect(129, 2, 14, 14, timber[0]);
  rect(131, 0, 10, 16, timber[2]);
  rect(138, 9, 2, 2, gold[3]);

  // 梁、歯車、鎖でつるしたおもり、結び目のある鐘の綱。
  for (const u of [47, 108]) rect(u, 52, 6, 68, timber[0]);
  for (const v of [60, 84]) rect(42, v, 78, 6, timber[1]);
  for (const [cx, cy, r] of [[68, 77, 21], [98, 87, 13]] as const) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
      const d = Math.hypot(a, b), angle = Math.atan2(b, a);
      if (d > r - (Math.cos(angle * 12) > 0 ? 0 : 3)) continue;
      if (d < 4 || d > r - 6 || Math.abs(Math.sin(angle * 3)) * d < 3)
        rect(cx + a, cy + b, 1, 1, d < 4 ? steel[2] : b < 0 ? gold[2] : bronze[2]);
    }
  }
  for (const [u, v] of [[94, 114], [117, 130]] as const) {
    rect(u, 51, 2, v - 51, steel[0]);
    rect(u - 4, v, 10, 21, bronze[1]);
    for (const dy of [1, 16]) rect(u - 4, v + dy, 10, 3, gold[2]);
  }
  rect(55, 50, 4, 68, rope[1]);
  for (let i = 0; i < 16; i++) rect(55, 51 + i * 4, 3, 2, rope[3]);
  rect(53, 113, 8, 6, rope[2]);
}
