import { expect, test } from "vitest";
import { TOWN, withBuildings } from "@nutmeg/shared";
import { storedWorkshops } from "./stored-workshops";

test("人数のない、前の版で保存した工房からも町の地図を作れる", () => {
  const old = [{ plot: 4, name: "例", kind: "PJ", color: "#abcdef", stage: 2, progress: 0, built: 10 }] as const;
  const shops = storedWorkshops(old);
  expect(shops[0]?.members).toBe(0);
  expect(() => withBuildings(TOWN, 0, shops)).not.toThrow();
});

test("保存した人数は、そのまま使う", () => {
  expect(storedWorkshops([{ plot: 4, members: 12 }])[0]?.members).toBe(12);
  expect(storedWorkshops(undefined)).toEqual([]);
});
