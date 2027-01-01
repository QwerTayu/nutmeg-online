import { expect, test } from "vitest";
import { workshopAt } from "./growth";
import { deskCount, workshopLayout, mapOf, withBuildings, workshopId } from "./town-map";
import { TOWN } from "./town";

test("workshop doors face the street and lead back to walkable ground", () => {
  const shops = Array.from({ length: 9 }, (_, i) =>
    workshopAt({ members: 5, plot: i + 1, name: "例", kind: "PJ", color: "#abcdef" }, 0));
  const town = withBuildings(TOWN, 0, shops);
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

test.each([[0,4,6,5],[5,8,6,7],[7,8,6,7],[11,12,6,9],[13,16,6,12],[16,20,7,12]] as const)("人数 %i の机と通路", (members, seats, width, height) => {
  expect(deskCount(members)).toBe(seats);
  const shop = workshopAt({ members, plot: 4, name: "例", kind: "PJ", color: "#abcdef" }, 0);
  const { bench } = workshopLayout(shop);
  expect(bench).toBe(width);
  const map = mapOf(withBuildings(TOWN, 0, [shop]), workshopId(4));
  expect(map.height).toBe(height);
  // 机のマスだけを塞ぎ、椅子と通路は歩ける。
  const desk = ({x, y}: {x: number; y: number}) => seats <= 12
    ? (x === 2 || x === 3) && y >= 2 && y <= height - 2
    : x >= 1 && x <= bench - 2 && [3, 4, 8, 9].includes(y);
  for (let x=0; x<bench; x++) for (let y=1; y<height; y++) {
    expect(map.walkable({x,y})).toBe(!desk({x,y}));
  }
});

test.each([-1, 1.5, NaN, Infinity])("人数 %i は受け付けない", n => {
  expect(() => deskCount(n)).toThrow(RangeError);
});

test.each([
  ["PJ", 0, false], ["PJ", 10, true], ["PJ", 20, true], ["TM", 20, false],
] as const)("rooms for %s after %i", (kind, built, gallery) => {
  const shop = workshopAt({ members: 5, plot: 4, name: "例", kind, color: "#abcdef" }, built);
  const town = withBuildings(TOWN, 0, [shop]);
  const map = mapOf(town, workshopId(4));
  expect(town.maps.has(workshopId(5))).toBe(false);
  expect(map.doors[0]?.tile).toEqual({x:9,y:6});
  expect(map.width).toBe(gallery ? 18 : 12);
  for (let x=3; x<=11; x++) expect(map.walkable({ x, y: 6 })).toBe(true);
  for (const x of [12,13]) expect(map.walkable({ x, y: 6 })).toBe(gallery);
  expect(map.walkable({ x: 6, y: 5 })).toBe(false);
  expect(mapOf(town, town.spawn.map).walkable(map.doors[0]!.to.tile)).toBe(true);
});
