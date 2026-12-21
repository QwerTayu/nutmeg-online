import { it, expect } from "vitest";
import { available } from "./devices";
import { micOn, nearest, space } from "./voice";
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

it("音量が大きい（近い）順に6人を選ぶ", () => {
  const levels = new Map([1, 5, 3, 7, 2, 4, 6].map(n => [String(n), n / 7]));
  expect(nearest(levels).map(([id]) => id)).toEqual(["7", "6", "5", "4", "3", "2"]);
});

it("スピーカーを戻してもマイクは切れたまま", () => {
  const muted = micOn(false, true);
  expect(muted).toBe(false);
  expect(micOn(true, muted)).toBe(false);
});
it.each([true, false])("スピーカーが切れている間はスペースで話せない（長押し %s）", hold => {
  expect(micOn(false, space(false, hold, true, false))).toBe(false);
});
it("保存した機器がなければ既定に戻る", () => {
  expect(available("lost", [{ deviceId: "usb" }])).toBe("");
  expect(available("usb", [{ deviceId: "usb" }])).toBe("usb");
});
