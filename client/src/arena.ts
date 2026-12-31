import Phaser from "phaser";
import { colorHex } from "@nutmeg/shared";
import { arenaInside, ARENA_SIZE } from "./arena-inside";
import { arenaOutside, OUTSIDE_SIZE } from "./arena-outside";
import type { Rect } from "./arena-paint";

export function drawArena(scene: Phaser.Scene, x: number, y: number, inside: boolean) {
  // 地図を描き直しても、絵はゲームごとに内外の 2 枚だけ。
  const key = inside ? "arena-inside" : "arena-outside";
  if (!scene.textures.exists(key)) {
    const size = inside ? ARENA_SIZE : OUTSIDE_SIZE;
    const texture = scene.textures.createCanvas(key, size, size);
    if (!texture) throw new Error("闘技場のテクスチャを作れませんでした");
    const ctx = texture.context;
    const paint = inside ? arenaInside : arenaOutside;
    const paintRect: Rect = (u, v, w, h, c, alpha = 1) => {
      ctx.fillStyle = colorHex(c);
      ctx.globalAlpha = alpha;
      ctx.fillRect(u, v, w, h);
    };
    paint(paintRect);
    texture.refresh();
    texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
  scene.add.image(x, y, key).setOrigin(0).setScale(2);
}
