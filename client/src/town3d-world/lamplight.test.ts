import { OUTDOOR } from "@nutmeg/shared";
import { Color, type DataTexture, MeshLambertMaterial } from "three";
import { expect, test } from "vitest";
import { NOON, daylight } from "../daylight";
import { lamplight } from "./lamplight";
import { worldOf } from "../view3d";
import { LIGHTS, scattered } from "./places";
import { SIZE } from "./relief";

const NIGHT = daylight(Date.parse("2026-12-22T00:00+09:00"));
const TILE = SIZE / OUTDOOR.width;

// 夜の、平らな地面の (x, z) に届く光。空の光・主の光と、光だまり。
function ground() {
  const { lit, shine } = lamplight(), material = lit(new MeshLambertMaterial());
  shine(NIGHT);
  const { data, width } = (material.lightMap as DataTexture).image as { data: Uint8Array; width: number };
  const open = NIGHT.skyC.clone().multiplyScalar(NIGHT.hemi).add(NIGHT.keyC.clone().multiplyScalar(NIGHT.key * NIGHT.sun.y));
  const pool = (x: number, z: number) => {
    const i = (Math.floor((z / SIZE) * width) * width + Math.floor((x / SIZE) * width)) * 4;
    return new Color(data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255).convertSRGBToLinear().multiplyScalar(material.lightMapIntensity);
  };
  return { open, pool, at: (x: number, z: number) => pool(x, z).add(open) };
}
const bright = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

test("夜は、どの灯りからも 1 マス離れた地面が、灯りのない地面の 2 倍より明るく、暖かい色になる", () => {
  const { open, pool, at } = ground();
  expect(open.b).toBeGreaterThan(open.r);
  for (const [x, , z] of LIGHTS) {
    const near = at(x, z + TILE);
    expect(bright(near) / bright(open)).toBeGreaterThan(2);
    expect(near.r).toBeGreaterThan(near.b);
  }
  // 広場の真ん中には届かない。
  expect(bright(pool(24 * TILE, 23.5 * TILE))).toBe(0);
});

test("昼は、にじみも光だまりも出さない。地面があとから届いても、そのときの明るさになる", () => {
  const { halos, lit, shine } = lamplight(), early = lit(new MeshLambertMaterial());
  shine(NIGHT);
  const late = lit(new MeshLambertMaterial());
  expect([halos.visible, early.lightMapIntensity > 0]).toEqual([true, true]);
  expect(late.lightMapIntensity).toBe(early.lightMapIntensity);
  shine(NOON);
  expect([halos.visible, early.lightMapIntensity, late.lightMapIntensity]).toEqual([false, 0, 0]);
});

test("灯りは、町に立てた街灯の全部と、酒場・港の案内所・図書館の扉のわきにある", () => {
  const posts = scattered().filter(({ recipe }) => recipe[0] === "lamp").flatMap(({ at }) => at);
  expect(LIGHTS.slice(0, posts.length)).toEqual(posts.map(([x, y, z]) => [x, y + 47, z]));
  expect(LIGHTS.slice(posts.length)).toHaveLength(8);
  // 夜は、どの扉の前も、灯りのない地面の 2 倍より明るい。
  const { open, at } = ground(), doors = OUTDOOR.doors.filter(({ to }) => ["tavern", "harbor-office", "library"].includes(to.map));
  expect(new Set(doors.map(({ to }) => to.map)).size).toBe(3);
  for (const { to, tile } of doors) {
    const { x, z } = worldOf(tile);
    expect(bright(at(x, z)) / bright(open), `${to.map} ${tile.x},${tile.y}`).toBeGreaterThan(2);
  }
});
