import { type MemberId } from "@nutmeg/shared";
import { expect, test } from "vitest";
import { lookOf } from "./look";

test("選ぶ前の姿は段階 24 と同じ", () => {
  expect(["1", "2", "3", "4", "5"].map(id => Object.values(lookOf(id as MemberId)).join("/"))).toMatchInlineSnapshot(`
    [
      "cat/deep/calm/gold/none/curly/flax/smith/hide/none",
      "dog/fair/smile/gold/none/bob/milk/smith/hide/cap",
      "dog/deep/round/gold/stubble/bun/chestnut/merchant/hide/straw",
      "human/umber/bright/slate/none/braid/chestnut/merchant/hide/none",
      "human/tan/bright/plum/none/braid/chestnut/merchant/hide/circlet",
    ]
  `);
});
