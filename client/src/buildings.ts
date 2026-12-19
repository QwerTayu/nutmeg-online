import { OUTDOOR, type Workshop } from "@nutmeg/shared";
import type Phaser from "phaser";
import art from "./buildings.json";
import { canvasPxPerTownPx } from "./scale";
import type { Box } from "./plaza-view";

function mix(a: number, b: number, ratio: number) {
  const channel = (shift: number) => {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    return Math.round(x + (y - x) * ratio) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

export function drawPixels(g: Phaser.GameObjects.Graphics, stage: number, shop?: Workshop) {
  const pixels = !shop ? art.towers[stage] : shop.kind === "TM" ? art.shed : art.houses[stage - 1];
  const guild = parseInt(shop?.color.slice(1) ?? "0", 16);
  const roof = mix(guild, 0x6a5a4c, 0.35);
  const colors: Record<string, number> = {
    guild, roof, shade: mix(guild, 0, 0.3), joint: mix(roof, 0, 0.25), upper: mix(roof, 0xffffff, 0.18),
  };
  g.clear();
  for (const [x,y,w,h,ink] of pixels as [number,number,number,number,string][]) {
    g.fillStyle(colors[ink] ?? parseInt(ink.slice(1), 16)).fillRect(x,y,w,h);
  }
}

export function workshopLot(plot: number) {
  return OUTDOOR.lots.find(lot => lot.name === `工房 ${plot}`)!;
}

export function drawWorkshop(scene: Phaser.Scene, box: Box, shop: Workshop) {
  const house = scene.add.graphics().setPosition(box.left, box.top).setScale(2);
  drawPixels(house, shop.stage, shop);
  const x = (box.left + box.right) / 2;
  const label = scene.add.text(x, box.top + 53, shop.name, {
    fontFamily: "sans-serif", fontSize: "12px", fontStyle: "bold", color: "#321e0e",
    resolution: canvasPxPerTownPx(),
  }).setOrigin(0.5, 0.5);
  label.setScale(Math.min(1, 66 / label.width), Math.min(1, 15 / label.height));
  if (shop.kind === "PJ") {
    house.fillStyle(0x000000, 0.55).fillRect(18,-3,28,2);
    house.fillStyle(0x7fd17f).fillRect(18,-3,28 * (shop.stage - 1 + shop.progress / 10) / 2,2);
  }
  return { house, label, stage: shop.stage };
}
