import { type MapId, OUTDOOR, TOWN, type Tile, withBuildings, workshopAt, holds, mapOf } from "@nutmeg/shared";
import { describe, expect, test } from "vitest";
import { mapOrigins, tapTarget } from "./maps";
import { TILE_PX } from "./scale";

describe("mapOrigins", () => {
  const origins = mapOrigins(TOWN);

  test("puts the outdoor harbour at the top left", () => {
    expect(origins.get(OUTDOOR.id)).toEqual({ x: 0, y: 0 });
  });

  // 横持ちの大きな画面（幅 2560 CSS px、1 マス 44 CSS px）でも、となりのマップは映らない。
  test("leaves more than a wide screen between maps, so the camera never shows another map", () => {
    const placed = [...TOWN.maps.values()].map((map) => ({ map, at: origins.get(map.id) })).sort((a, b) => (a.at?.x ?? 0) - (b.at?.x ?? 0));
    expect(placed).toHaveLength(TOWN.maps.size);
    for (let i = 1; i < placed.length; i++) {
      const before = placed[i - 1];
      const gap = (placed[i]?.at?.x ?? 0) - ((before?.at?.x ?? 0) + (before?.map.width ?? 0) * TILE_PX);
      expect(gap / TILE_PX).toBeGreaterThan(2560 / 44);
    }
  });
});

test("鐘楼が建つ前も、工房の中を鐘楼の中の絵に重ねない", () => {
  const shop = workshopAt({ members: 5, plot: 4, kind: "PJ", name: "例", color: "#123456" }, 0);
  const at = (stage: number) => mapOrigins(withBuildings(TOWN, stage, [shop])).get("workshop-4" as MapId);
  expect(at(3)).toEqual(at(4));
});

describe("tapTarget", () => {
  const office = OUTDOOR.lots.find((lot) => lot.built);
  const [door] = OUTDOOR.doors;

  test("walks to the door when you tap a built building", () => {
    expect(office).toBeDefined();
    if (office === undefined) return;
    const roof = { x: office.x + 1, y: office.y + 1 };
    expect(OUTDOOR.walkable(roof)).toBe(false);
    expect(tapTarget(OUTDOOR, roof)).toEqual(door?.tile);
  });

  test("4 段で鐘楼の敷地から南の扉を選べる", () => {
    const tap = { x: 16, y: 15 };
    expect(tapTarget(mapOf(withBuildings(TOWN, 3, []), OUTDOOR.id), tap)).toEqual(tap);
    expect(tapTarget(mapOf(withBuildings(TOWN, 4, []), OUTDOOR.id), tap)).toEqual({ x: 17, y: 18 });
  });

  test("複数の入口がある建物では、押したところからいちばん近い扉から入る", () => {
    expect(tapTarget(OUTDOOR, { x: 39, y: 18 })).toEqual({ x: 40, y: 18 });
    expect(tapTarget(OUTDOOR, { x: 37, y: 20 })).toEqual({ x: 38, y: 21 });
    expect(tapTarget(OUTDOOR, { x: 25, y: 40 })).toEqual({ x: 25, y: 42 });
    for (const { tile } of OUTDOOR.doors) expect(tapTarget(OUTDOOR, tile)).toEqual(tile);
  });

  test("walks to the door itself", () => {
    expect(door !== undefined && tapTarget(OUTDOOR, door.tile)).toEqual(door?.tile);
  });

  test("walks onto a building site, since nothing stands there yet", () => {
    const site = OUTDOOR.lots.find((lot) => !lot.built);
    const tile: Tile = { x: site?.x ?? 0, y: site?.y ?? 0 };
    expect(site !== undefined && holds(site, tile)).toBe(true);
    expect(tapTarget(OUTDOOR, tile)).toEqual(tile);
  });

  test("walks to any other tile as tapped, inside a building too", () => {
    expect(tapTarget(OUTDOOR, { x: 20, y: 21 })).toEqual({ x: 20, y: 21 });
    expect(tapTarget(mapOf(TOWN, "harbor-office" as MapId), { x: 3, y: 5 })).toEqual({ x: 3, y: 5 });
  });
});
