import { expect, test } from "vitest";
import { OUTDOOR, TOWN, TOWN_JSON, mapIdIn, mapOf, withBuildings, workshopAt } from "@nutmeg/shared";
import { groundColors, groundPixels } from "./ground3d";
import { mapColors } from "./minimap";

test("屋外の地面は、右下の地図と同じ色", () => {
  expect(groundColors(OUTDOOR)).toEqual(mapColors(OUTDOOR, TOWN_JSON.town, TOWN.structures));
});

test("建物の中は、地図のファイルのタイルの種類から色を引き、知らない種類の灰色を使わない", () => {
  for (const id of ["tavern", "harbor-office", "arena", "library", "market"] as const) {
    const map = mapOf(TOWN, mapIdIn(TOWN, id)!);
    const colors = groundColors(map);
    expect(colors).toHaveLength(map.width * map.height);
    expect(colors).not.toContain("#808080");
  }
});

test("工房の中は、歩けるマスを床、歩けないマスを壁の色にする", () => {
  const plot = Number(OUTDOOR.lots.find(lot => lot.name.startsWith("工房 "))?.name.slice(3));
  const town = withBuildings(TOWN, 0, [workshopAt({ plot, name: "octocat", kind: "PJ", color: "#3b6484", members: 3 }, 0)]);
  const shop = [...town.maps.values()].find(map => !TOWN.maps.has(map.id));
  expect(shop).toBeDefined();
  const colors = groundColors(shop!);
  const at = (x: number, y: number) => colors[y * shop!.width + x];
  const walkable = [...Array(shop!.width * shop!.height).keys()].map(i => shop!.walkable({ x: i % shop!.width, y: Math.floor(i / shop!.width) }));
  expect(new Set(colors).size).toBe(2);
  for (let i = 0; i < colors.length; i++) expect(colors[i] === at(0, 0)).toBe(walkable[i] === walkable[0]);
});

test("絵の 1 行目は、地図のいちばん下の行", () => {
  // 2×2 マス。左上が赤、右上が緑、左下が青、右下が白。
  const pixels = groundPixels(["#ff0000", "#00ff00", "#0000ff", "#ffffff"], 2, 2);
  expect([...pixels]).toEqual([0, 0, 255, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
});
