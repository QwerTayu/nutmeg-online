import { expect, test } from "vitest";
import { facilityDone, workshopFraction } from "./plaza";

test("鐘楼の札は、建ち終わるまでだけ出す", () => {
  expect([0, 4, 5].map(stage => facilityDone({ stage }))).toEqual([false, false, true]);
});

test("工房の棒は、PJ の工房が建ち終わるまでだけ出す", () => {
  const at = (kind: "PJ" | "TM", stage: number, progress: number) => workshopFraction({ kind, stage, progress });
  expect([at("PJ", 1, 0), at("PJ", 2, 5), at("PJ", 3, 0), at("TM", 1, 0)]).toEqual([0, 0.75, undefined, undefined]);
});
