import { expect, test } from "vitest";
import { shownAbove } from "./keyboard";

const view = (height: number, pageTop = 0, scale = 1) => ({ height, pageTop, scale });

test("打つ欄でキーボードが出たら、見えている範囲を返す", () => {
  expect(shownAbove(view(480, 290), 779, true)).toEqual({ top: 290, height: 480 });
});
test("キーボードが出ていない間は、画面を縮めない", () => {
  expect(shownAbove(view(779), 779, true)).toBeUndefined();
  expect(shownAbove(view(480, 290), 779, false)).toBeUndefined();
});
test("指で広げて見ているのを、キーボードと取り違えない", () => {
  expect(shownAbove(view(390, 100, 2), 779, true)).toBeUndefined();
});
