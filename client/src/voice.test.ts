import { it, expect } from "vitest";
import { space } from "./voice";
it("入力中やメニューではスペースで話し始めない", () => {
  for (const hold of [true, false]) expect(space(false, hold, true, true)).toBe(false);
});
it("切り替えは押すたびに変わる", () => {
  expect(space(false, false, true, false)).toBe(true);
  expect(space(true, false, false, false)).toBe(true);
  expect(space(true, false, true, false)).toBe(false);
});
it("押している間だけ話す", () => {
  expect(space(false, true, true, false)).toBe(true);
  expect(space(true, true, false, false)).toBe(false);
});
