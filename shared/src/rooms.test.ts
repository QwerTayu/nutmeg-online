import { expect, test } from "vitest";
import { workshopAt } from "./growth";
import { mapOf, withWorkshops, workshopId } from "./town-map";
import { TOWN } from "./town";

test("workshop doors face the street and lead back to walkable ground", () => {
  const shops = Array.from({ length: 9 }, (_, i) =>
    workshopAt({ plot: i + 1, name: "例", kind: "PJ", color: "#abcdef" }, 0));
  const town = withWorkshops(TOWN, shops);
  const outside = mapOf(town, town.spawn.map);
  for (const { plot } of shops) {
    const lot = outside.lots.find(l => l.name === `工房 ${plot}`)!;
    const id = workshopId(plot);
    const x = lot.x + (lot.x === 45 ? 1 : 2);
    const y = lot.y + lot.height - 1;
    expect(outside.doors.find(d => d.to.map === id)?.tile).toEqual({ x, y });
    expect(outside.walkable(lot)).toBe(false);
    expect(outside.walkable({ x, y })).toBe(true);
    const front = { x, y: y + 1 };
    expect(mapOf(town, id).doors[0]?.to).toEqual({ map: outside.id, tile: front });
    expect(mapOf(TOWN, outside.id).walkable(front)).toBe(true);
  }
});

test.each([
  ["PJ", 0, false, false], ["PJ", 10, true, false], ["PJ", 20, true, true], ["TM", 20, false, false],
] as const)("rooms for %s after %i", (kind, built, bench, gallery) => {
  const shop = workshopAt({ plot: 4, name: "例", kind, color: "#abcdef" }, built);
  const town = withWorkshops(TOWN, [shop]);
  const map = mapOf(town, workshopId(4));
  expect(town.maps.has(workshopId(5))).toBe(false);
  expect(map.walkable({ x: 2, y: 9 })).toBe(true);
  for (const x of [5, 6]) expect(map.walkable({ x, y: 9 })).toBe(bench);
  for (const x of [2, 8]) for (const y of [4, 5, 6]) expect(map.walkable({ x, y })).toBe(gallery);
  expect(map.walkable({ x: 5, y: 8 })).toBe(false);
  expect(mapOf(town, town.spawn.map).walkable(map.doors[0]!.to.tile)).toBe(true);
});
