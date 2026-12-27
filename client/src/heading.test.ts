import { OUTDOOR, type Placed, TOWN, type Tile, type TownMap, WALK_SPEED, clear, distance, positionAt, rerouteMove, routePoint, standingAt, tileOf, walk } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { angleOf, apart, headingToward } from "./heading";
import { keyPath } from "./keys";

const degrees = Array.from({ length: 3600 }, (_, i) => (i / 10) * Math.PI / 180);

test("どの角からも 4 度は離れず、全部で 100 より多くの向きになる", () => {
  const all = new Set<string>();
  for (const angle of degrees) {
    const step = headingToward(angle);
    all.add(`${step.x},${step.y}`);
    expect(apart(angleOf(step), angle)).toBeLessThan(4 * Math.PI / 180);
  }
  expect(all.size).toBeGreaterThan(100);
});
test("縦横と斜めは、ちょうどその向きになる", () => {
  for (let k = 0; k < 8; k++) {
    const { x, y } = headingToward(k * Math.PI / 4);
    expect([x, y]).toEqual([Math.round(Math.cos(k * Math.PI / 4)) || 0, Math.round(Math.sin(k * Math.PI / 4)) || 0]);
  }
});
const open = { walkable: ({ x, y }: Tile) => Math.min(x, y) >= 0 && Math.max(x, y) < 60, id: "test", width: 60, height: 60, regions: [], doors: [], lots: [] } as unknown as TownMap;
test("どの向きに歩いていても、曲がるときも止まるときも、見た目の位置が 1/16 マスより飛ばず、曲がる点は 0.11 マス以内", () => {
  for (const angle of degrees) {
    const step = headingToward(angle), current = { path: keyPath(open, { x: 30, y: 30 }, step).path, startedAt: 0, speed: WALK_SPEED };
    for (const now of [90, 210, 333, 1777]) for (const rounding of ["nearest", "ahead"] as const) {
      const here = positionAt(current, now), start = routePoint(open, current, now, rounding);
      expect(distance(start, here)).toBeLessThan(0.11);
      const path = rounding === "ahead" ? [start] as const : keyPath(open, start, { x: -step.y, y: step.x }).path;
      const turned = rerouteMove({ current, path, now, map: open });
      expect(turned.ok).toBe(true);
      if (turned.ok) expect(distance(positionAt(turned.motion, now), here)).toBeLessThan(1 / 16);
    }
  }
});

test("町の中をでたらめに曲がり続けても、道は断られず、体が壁に入らない", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const doors = new Set(OUTDOOR.doors.map(({ tile }) => `${tile.x},${tile.y}`));
  const floor = Array.from({ length: OUTDOOR.width * OUTDOOR.height }, (_, i) => ({ x: i % OUTDOOR.width, y: Math.floor(i / OUTDOOR.width) })).filter(t => OUTDOOR.walkable(t) && !doors.has(`${t.x},${t.y}`));
  let turns = 0;
  for (let run = 0; run < 100; run++) {
    let me: Placed = { map: OUTDOOR.id, motion: standingAt(floor[Math.floor(random() * floor.length)]!, 0) }, now = 0, angle = random() * 2 * Math.PI;
    for (let i = 0; i < 40; i++) {
      now += 120 + random() * 300;
      angle += (random() - 0.5) * 2;
      const { x, y } = tileOf(positionAt(me.motion, now));
      if (doors.has(`${x},${y}`)) break;
      const stop = random() < 0.1, start = routePoint(OUTDOOR, me.motion, now, stop ? "ahead" : "nearest");
      const walked = walk(TOWN, me, OUTDOOR.id, stop ? [start] : keyPath(OUTDOOR, start, headingToward(angle)).path, now);
      if (!walked.ok) throw new Error(`${JSON.stringify(start)} から曲がれない: ${walked.reason}`);
      me = walked.placed;
      turns++;
      for (let k = 0; k < 5; k++) expect(clear(OUTDOOR, positionAt(me.motion, now + k * 60))).toBe(true);
    }
  }
  expect(turns).toBeGreaterThan(1000);
});
