import { MATERIAL_RAMPS } from "@nutmeg/shared";
import type Phaser from "phaser";

// 見本（PR #11 の buildings.js と halls.js）の色と並び。1 マスは 16 ドット。
const color = (mat: keyof typeof MATERIAL_RAMPS, shade: 0 | 1 | 2 | 3) => parseInt(MATERIAL_RAMPS[mat][shade].slice(1), 16);
const wood = color("timber", 1), plank = color("timber", 2), dark = color("leather", 0);
const gold = color("gold", 2), paper = color("cream", 3), green = color("green", 2), sage = color("sage", 2);
const books = [green, color("red", 2), gold, color("sea", 1), paper, color("plum", 2)];

export function drawLibrary(scene: Phaser.Scene, x: number, y: number, inside: boolean) {
  const g = scene.add.graphics({ x, y }).setScale(2);
  const rect = (u: number, v: number, w: number, h: number, c: number) => { g.fillStyle(c).fillRect(u, v, w, h); };
  const book = (u: number, v: number) => {
    rect(u - 6, v, 12, 7, dark);
    for (const dx of [-5, 1]) rect(u + dx, v + 1, 4, 5, paper);
  };
  if (!inside) {
    rect(0, 0, 96, 96, color("grass", 2));
    rect(6, 53, 84, 38, sage);
    for (let i = 0; i < 11; i++) rect(3 + i, 59 - 2 * i, 90 - 2 * i, 2, color("red", i % 2 ? 1 : 2));
    for (const u of [13, 27, 77]) {
      rect(u, 66, 8, 16, wood);
      rect(u + 1, 67, 6, 14, color("sea", 3));
      rect(u + 3, 67, 1, 14, wood);
      rect(u, 72, 8, 1, wood);
    }
    // 青銅の丸屋根と明かり取り
    rect(46, 2, 4, 12, gold);
    rect(43, 7, 10, 9, paper);
    for (let i = 0; i < 22; i++) {
      const half = Math.round(Math.sqrt(484 - i * i));
      rect(48 - half, 35 - i, 2 * half, 1, color("bronze", i > 15 ? 3 : 2));
      rect(48 - half, 35 - i, Math.floor(half / 2), 1, color("bronze", 1));
    }
    rect(25, 36, 46, 12, paper);
    for (let u = 28; u < 70; u += 7) rect(u, 38, 4, 8, color("sea", 2));
    rect(38, 60, 36, 34, paper);
    for (let i = 0; i < 16; i++) rect(35 + i, 62 - i, 42 - i * 2, 1, color("red", 2));
    book(56, 64);
    rect(48, 74, 16, 20, wood);
    rect(55, 74, 2, 20, dark);
    for (const u of [42, 52, 58, 68]) rect(u, 81, 2, 3, gold);
    rect(44, 94, 24, 2, color("lime", 2));
    // 東口。庇の下の扉と、工房通りへ続く敷居。
    rect(76, 29, 20, 22, paper);
    rect(75, 27, 21, 4, color("sea", 2));
    rect(80, 32, 14, 16, wood);
    rect(86, 32, 2, 16, dark);
    for (const u of [83, 89]) rect(u, 40, 2, 2, gold);
    rect(94, 32, 2, 16, color("lime", 2));
    return;
  }

  rect(0, 0, 256, 32, sage);
  rect(0, 32, 256, 144, plank);
  for (let v = 39; v < 176; v += 8) rect(0, v, 256, 1, wood);
  const shelf = (u: number, v: number, width: number, rows: number, covered = false) => {
    rect(u, v, width, rows * 6 + 2, dark);
    for (let j = 0; j < rows; j++) {
      for (let i = 2; i < width - 2; i += 3)
        rect(u + i, v + 1 + j * 6, 2, 5, books[(i + j + Math.floor(i / 5)) % books.length]!);
      rect(u, v + 6 + j * 6, width, 1, plank);
    }
    if (covered) {
      rect(u + 2, v + 2, width - 4, 15, color("plum", 2));
      for (let i = 4; i < width - 4; i += 5) rect(u + i, v + 2, 2, 15, color("plum", 1));
      rect(u, v + 1, width, 2, gold);
    }
  };
  for (const u of [5, 86, 170]) shelf(u, 0, 80, 5);
  for (const u of [56, 200]) {
    for (const dx of [-5, 4]) rect(u + dx, 6, 2, 39, plank);
    for (let v = 9; v < 45; v += 6) rect(u - 4, v, 9, 2, plank);
  }
  for (const u of [16, 192]) for (const v of [60, 108]) shelf(u, v, 48, 3, u === 192 && v === 108);
  rect(75, 70, 106, 87, gold);
  rect(77, 72, 102, 83, green);
  for (const v of [88, 136]) {
    for (const u of [109, 128, 147]) for (const dy of [-16, 16]) {
      rect(u - 5, v + dy - 5, 10, 10, wood);
      rect(u - 4, v + dy - 4, 8, 7, color("green", 3));
    }
    rect(97, v - 9, 62, 18, dark);
    rect(98, v - 8, 60, 14, plank);
    for (const u of [113, 143]) {
      rect(u - 1, v - 7, 2, 8, gold);
      rect(u - 4, v - 9, 8, 4, green);
    }
  }
  rect(121, 49, 14, 12, wood);
  book(128, 48);
  for (const u of [89, 167]) {
    rect(u - 3, 56, 6, 5, wood);
    rect(u - 6, 46, 12, 12, color("sea", 2));
    rect(u - 3, 47, 6, 6, gold);
  }
  for (const u of [10, 246]) {
    rect(u - 4, 164, 8, 8, wood);
    rect(u - 6, 156, 12, 10, green);
  }
  rect(127, 163, 18, 13, color("red", 2));
  rect(127, 173, 18, 2, gold);
  rect(243, 95, 13, 18, color("red", 2));
  rect(253, 95, 2, 18, gold);
}
