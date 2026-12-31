import type Phaser from "phaser";
import { ARENA, arenaLevel, colorNumber as color } from "@nutmeg/shared";

type Rect = (x: number, y: number, w: number, h: number, c: number, alpha?: number) => void;
const shadow = color("ink-deep"), stone = color("sand-base"), light = color("cream-light"), joint = color("earth-shade");
const wood = color("wood-deep"), plank = color("wood-hi"), sand = color("sand-hi");

export function drawArena(scene: Phaser.Scene, x: number, y: number, inside: boolean) {
  const g = scene.add.graphics({ x, y }).setScale(2);
  const rect: Rect = (x, y, w, h, c, alpha = 1) => { g.fillStyle(c, alpha).fillRect(x, y, w, h); };
  if (inside) arenaInside(rect);
  else {
    // 北に広げた1行は芝生。門は区画の南端に残す。
    rect(0, 0, 144, 144, color("grass-base"));
    arenaOutside((u, v, ...paint) => rect(u, v + 16, ...paint));
  }
}

// 1 マスは 16 ドット。柱の間が通り道。
function gate(rect: Rect, x: number, y: number) {
  rect(x, y, 16, 16, shadow);
  rect(x, y + 12, 16, 4, color("sand-base"));
  for (const left of [x - 4, x + 16]) {
    rect(left, y, 4, 16, wood);
    rect(left, y, 2, 15, plank);
  }
  rect(x - 6, y - 3, 28, 5, wood);
  rect(x - 6, y - 3, 28, 2, plank);
  rect(x + 6, y - 2, 4, 3, color("accent-gold"));
}

function arenaInside(rect: Rect) {
  rect(0, 0, 336, 336, shadow);
  ARENA.forEach((row, j) => [...row].forEach((cell, i) => {
    const x = i * 16, y = j * 16;
    if (cell === " ") return;
    if (cell === "W") {
      for (let k = 0; k < 4; k++) {
        rect(x, y + k * 4, 16, 3, color("slate-shade"));
        rect(x + (k % 2) * 8, y + k * 4, 1, 3, shadow);
      }
    } else if (cell === "S") {
      rect(x, y, 16, 16, wood);
      for (let k = 0; k < 16; k += 4) rect(x + k, y, 3, 16, plank);
      if (ARENA[j + 1]?.[i] !== "S") {
        rect(x, y + 12, 16, 4, wood);
        rect(x, y + 12, 16, 1, color("accent-gold"));
      }
    } else if (cell === ".") {
      rect(x, y, 16, 16, sand);
      rect(x + (i * 3 + j * 7) % 13, y + (i * 7 + j) % 15, 2, 1, color("sand-base"));
    } else if (cell !== "D") {
      const level = arenaLevel(i, j);
      rect(x, y, 16, 16, stone);
      rect(x, y, 16, 16, light, level / 40);
      rect(x, y + 15, 16, 1, shadow, 0.2);
      // 低い段に向いた縁に石の厚みを描く。
      for (const dx of [-1, 1]) {
        if (arenaLevel(i + dx, j) >= level) continue;
        rect(x + (dx < 0 ? 0 : 13), y, 3, 16, joint);
        rect(x + (dx < 0 ? 3 : 12), y, 1, 16, light);
      }
      if (arenaLevel(i, j + 1) < level) rect(x, y + 13, 16, 3, joint);
    }
  }));
  gate(rect, 160, 320);
}

// 9×9 マスの南8行。輪の奥から石を積み、左側だけ高い壁が残っている。
function arenaOutside(rect: Rect) {
  for (let y = -40; y <= 40; y++) {
    const w = Math.round(60 * Math.sqrt(1 - (y / 40) ** 2));
    rect(72 - w, 68 + y, 2 * w, 1, sand);
  }
  for (let n = -16; n <= 16; n++) {
    const angle = n * Math.PI / 16;
    const x = 72 + Math.round(62 * Math.sin(angle)), y = 72 - Math.round(48 * Math.cos(angle));
    const rows = n < -3 && n > -14 ? 7 : n > 2 && n < 13 ? 2 : 4;
    rect(x - 7, y - rows * 5, 14, rows * 5, joint);
    for (let k = 1; k <= rows; k++) rect(x - 6, y - k * 5, 13, 4, k === rows ? light : stone);
    if (rows === 7) {
      rect(x - 4, y - 21, 8, 20, shadow);
      rect(x - 2, y - 23, 4, 2, shadow);
    }
  }
  // 右の足場。筋交いと二段の作業床。
  for (const x of [102, 118, 134]) {
    rect(x, 23, 4, 73, wood);
    rect(x, 23, 2, 72, plank);
  }
  for (const y of [35, 61]) {
    for (let k = 0; k < 32; k++) rect(104 + k, y + 24 - Math.floor(k * 0.75), 2, 3, wood);
    rect(98, y, 44, 5, wood);
    rect(98, y, 44, 2, plank);
  }
  gate(rect, 64, 112);
}
