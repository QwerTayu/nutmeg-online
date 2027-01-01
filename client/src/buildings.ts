import { workshopFraction } from "./plaza";
import furniture from "./furniture.json";
import { workshopLayout, isWestWorkshop, OUTDOOR, type Workshop } from "@nutmeg/shared";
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
  const mirror = shop && isWestWorkshop(workshopLot(shop.plot));
  for (const [x,y,w,h,ink] of pixels as [number,number,number,number,string][]) {
    g.fillStyle(colors[ink] ?? parseInt(ink.slice(1), 16)).fillRect(mirror ? 64 - x - w : x,y,w,h);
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
  const fraction = workshopFraction(shop);
  if (fraction !== undefined) {
    house.fillStyle(0x000000, 0.55).fillRect(18,-3,28,2);
    house.fillStyle(0x7fd17f).fillRect(18,-3,28 * fraction,2);
  }
  return { house, label, stage: shop.stage };
}

export function drawRooms(scene: Phaser.Scene, x: number, y: number, shop: Workshop) {
  const g = scene.add.graphics().setPosition(x, y).setScale(2);
  const guild = parseInt(shop.color.slice(1), 16);
  function rect(x: number, y: number, w: number, h: number, color: number) {
    g.fillStyle(color).fillRect(x, y, w, h);
  }
  function floor(x: number, y: number, w: number, h: number) {
    rect(x, y, w, h, 0x9a7048);
    for (let i = 0; i < h; i += 4) {
      rect(x, y + i + 3, w, 1, 0x7a5636);
      for (let j = (i / 4 * 5) % 12; j < w; j += 12) rect(x + j, y + i, 1, 3, 0x7a5636);
    }
  }
  function room(x: number, y: number, w: number, items: typeof furniture.shop) {
    rect(x, y, w, 16, 0x5a6078);
    rect(x, y, w, 3, 0x7a80a0);
    for (const dy of [8, 13]) rect(x, y + dy, w, 1, 0x474c62);
    for (let i = 6; i < w; i += 10) rect(x + i, y + 3, 1, 5, 0x474c62);
    floor(x, y + 16, w, 64);
    for (const [dx, dy, width, height, ink] of items as [number,number,number,number,string][]) {
      if (dx + width > w) continue;
      rect(x + dx, y + dy, width, height, ink === "guild" ? guild : parseInt(ink.slice(1), 16));
    }
  }
  function desk(x:number,y:number,flip:boolean){
    const R=(dx:number,dy:number,w:number,h:number,c:number)=> {
      const offset = flip ? 16-dy-h : dy;
      if (vertical) rect(x+offset, y+dx, h,w,c);
      else rect(x+dx, y+offset, w,h,c);
    };
    R(0,1,16,15,0x6e4a2c); R(1,1,14,13,0xc08a52); R(1,2,14,1,0xd29c62);
    R(3,10,10,5,0x3a4658); R(4,11,8,3,0x8fe6ff); R(5,12,3,1,0xd8f7ff); R(2,3,6,5,0xeadfc4); R(3,4,4,1,0xb9a27a); R(3,6,4,1,0xb9a27a); R(11,3,3,3,0x5e3b1c); R(11,2,3,2,0xffd36a);
  }
  function chair(x:number,y:number){ rect(x+4,y+4,8,8,0x5a3822); rect(x+5,y+5,6,6,0x8a5a34); }
  const { vertical, bench, store, gallery, height } = workshopLayout(shop);
  const left = store * 16;
  const top = (height - 5) * 16;
  room(0, 0, bench * 16, []);
  floor(0, 80, bench * 16, top);
  if (vertical) {
    for (let row = 2; row < height - 1; row++) {
      chair(16, row*16);
      desk(32, row*16, false);
      desk(48, row*16, true);
      chair(64, row*16);
    }
  } else for (const row of [2, 7]) for (let col = 1; col < bench - 1; col++) {
    chair(col*16, row*16);
    desk(col*16, row*16+16, false);
    desk(col*16, row*16+32, true);
    chair(col*16, row*16+48);
  }
  function divider(x:number) {
    rect(x, top, 16, 80, 0x474c62);
    rect(x, top, 16, 3, 0x7a80a0);
    floor(x, top+64, 16, 16);
  }
  divider(left-16);
  room(left, top, 80, furniture.shop);
  rect(left+22, top+50, 36, 14, guild);
  rect(left+32, top+76, 16, 4, 0x7a2e2e);
  if (gallery) {
    divider(left+80);
    room(left+96, top, 80, furniture.gallery);
  }
  const sign = scene.add.text(x + left*2 + 80, y + height * 32 + 18, shop.name + "の工房", {
    fontFamily: "sans-serif", fontSize: "12px", color: "#ffe8ba", resolution: canvasPxPerTownPx(),
  }).setOrigin(0.5, 0);
  sign.setScale(Math.min(1, 156 / sign.width));
  return [g, sign];
}
