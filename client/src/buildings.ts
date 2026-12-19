import { OUTDOOR, type Workshop } from "@nutmeg/shared";
import type Phaser from "phaser";
import art from "./buildings.json";
import { canvasPxPerTownPx } from "./scale";
import type { Box } from "./plaza-view";

export function drawPixels(g: Phaser.GameObjects.Graphics, tower: boolean, stage: number, color = "#2f8f83") {
  const pixels = tower ? art.towers[stage] : art.houses[stage - 1];
  const guild = parseInt(color.slice(1), 16);
  const shade = (guild >> 1 & 0x7f7f7f) + (guild >> 2 & 0x3f3f3f);
  g.clear();
  for (const [x,y,w,h,ink] of pixels as [number,number,number,number,string][]) {
    const fill = ink === "#2f8f83" ? guild : ink === "#1f6a61" ? shade : parseInt(ink.slice(1), 16);
    g.fillStyle(fill).fillRect(x,y,w,h);
  }
}

export function workshopLot(plot: number) {
  return OUTDOOR.lots.find(lot => lot.name === `工房 ${plot}`)!;
}

export function drawWorkshop(scene: Phaser.Scene, box: Box, shop: Workshop) {
  const house = scene.add.graphics().setPosition(box.left, box.top).setScale(2);
  drawPixels(house, false, shop.stage, shop.color);
  const x = (box.left + box.right) / 2;
  const label = scene.add.text(x, box.top - 7, shop.name, {
    fontFamily: "sans-serif", fontSize: "12px", color: "#ffffff",
    stroke: "#1d2230", strokeThickness: 3, resolution: canvasPxPerTownPx(),
  }).setOrigin(0.5, 1);
  if (label.width > 124) label.setScale(124 / label.width);
  if (shop.kind === "PJ") {
    house.fillStyle(0x000000, 0.55).fillRect(18,-3,28,2);
    house.fillStyle(0x7fd17f).fillRect(18,-3,28 * (shop.stage - 1 + shop.progress / 10) / 2,2);
  }
  return { house, label, stage: shop.stage };
}
