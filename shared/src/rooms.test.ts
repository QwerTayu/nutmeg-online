import { expect, test } from "vitest";
import { workshopAt } from "./growth";
import { deskCount, workshopLayout, mapOf, withWorkshops, workshopId } from "./town-map";
import { TOWN } from "./town";

test("workshop doors face the street and lead back to walkable ground", () => {
  const shops = Array.from({ length: 9 }, (_, i) =>
    workshopAt({ members: 5, plot: i + 1, name: "例", kind: "PJ", color: "#abcdef" }, 0));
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

test.each([[0,4],[5,8],[7,8],[11,12],[13,16]] as const)("人数 %i の机と通路", (members, seats) => {
  expect(deskCount(members)).toBe(seats);
  const shop = workshopAt({ members, plot: 4, name: "例", kind: "PJ", color: "#abcdef" }, 0);
  const { bench } = workshopLayout(shop);
  expect(bench).toBe(seats/4+2);
  const map = mapOf(withWorkshops(TOWN, [shop]), workshopId(4));
  for (let x=0; x<bench; x++) for (let y=1; y<=11; y++) {
    expect(map.walkable({x,y})).toBe(x === 0 || x === bench-1 || [1,6,11].includes(y));
  }
});

test.each([-1, 1.5, NaN, Infinity])("人数 %i は受け付けない", n => {
  expect(() => deskCount(n)).toThrow(RangeError);
});

test.each([
  ["PJ", 0, false], ["PJ", 10, true], ["PJ", 20, true], ["TM", 20, false],
] as const)("rooms for %s after %i", (kind, built, gallery) => {
  const shop = workshopAt({ members: 5, plot: 4, name: "例", kind, color: "#abcdef" }, built);
  const town = withWorkshops(TOWN, [shop]);
  const map = mapOf(town, workshopId(4));
  expect(town.maps.has(workshopId(5))).toBe(false);
  expect(map.doors[0]?.tile).toEqual({x:7,y:11});
  expect(map.width).toBe(gallery ? 16 : 10);
  for (let x=3; x<=9; x++) expect(map.walkable({ x, y: 11 })).toBe(true);
  for (const x of [10,11]) expect(map.walkable({ x, y: 11 })).toBe(gallery);
  expect(map.walkable({ x: 4, y: 10 })).toBe(false);
  expect(mapOf(town, town.spawn.map).walkable(map.doors[0]!.to.tile)).toBe(true);
});
