import { expect, test } from "vitest";
import { workshopAt } from "./growth";

test.each([[0,1,0],[9,1,9],[10,2,0],[19,2,9],[20,3,0],[25,3,0]] as const)("工房の資源 %i", (amount, stage, progress) => {
  const guild = { members: 5, plot: 1, name: "例", color: "#112233" };
  expect(workshopAt({...guild, kind: "PJ"}, amount)).toMatchObject({stage, progress});
  expect(workshopAt({...guild, kind: "TM"}, amount)).toMatchObject({stage: 1, progress: 0, built: 0});
});
