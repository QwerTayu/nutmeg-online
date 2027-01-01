import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { listenForLook } from "./look";

beforeEach(() => { vi.stubGlobal("document", { querySelector: () => null, activeElement: null }); });
afterEach(() => { vi.unstubAllGlobals(); });

function screen(walks = true) {
  const caught = new Set<number>();
  const canvas = Object.assign(new EventTarget(), {
    setPointerCapture: (id: number) => { caught.add(id); }, hasPointerCapture: (id: number) => caught.has(id), releasePointerCapture: (id: number) => { caught.delete(id); },
    getBoundingClientRect: () => ({ left: 0, width: 400 }),
  });
  const state = { active: true }, sweep = vi.fn(), tap = vi.fn();
  const check = listenForLook(canvas as unknown as HTMLElement, { active: () => state.active, sweep, walks: () => walks, tap });
  const point = (type: string, clientX: number, clientY: number, pointerType = "touch", pointerId = 1) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { pointerType, pointerId, button: type === "pointermove" ? -1 : 0, clientX, clientY }));
  return { state, sweep, tap, point, check, caught };
}

test("指は右半分で見回す。左半分の指では見回さない", () => {
  const { sweep, tap, point } = screen();
  point("pointerdown", 100, 400);
  point("pointermove", 160, 400);
  point("pointerup", 160, 400);
  expect(sweep).not.toHaveBeenCalled();
  point("pointerdown", 300, 400);
  // 6 px までは、短押しかもしれないので回さない。
  point("pointermove", 304, 400);
  expect(sweep).not.toHaveBeenCalled();
  point("pointermove", 320, 410);
  // 左半分に入っても、離すまでは見回す。
  point("pointermove", 120, 410);
  expect(sweep.mock.calls).toEqual([[16, 10], [-200, 0]]);
  point("pointerup", 120, 410);
  expect(tap).not.toHaveBeenCalled();
});

test("2 本目の指の動きは、見回している指と混ぜない", () => {
  const { sweep, point } = screen();
  point("pointerdown", 300, 400, "touch", 1);
  point("pointerdown", 350, 400, "touch", 2);
  point("pointermove", 390, 400, "touch", 2);
  point("pointerup", 390, 400, "touch", 2);
  expect(sweep).not.toHaveBeenCalled();
  point("pointermove", 320, 400, "touch", 1);
  expect(sweep.mock.calls).toEqual([[20, 0]]);
});

test("マウスは全面でなぞって見回し、動かさずに離すと歩く。人と掲示板の上、指では歩かない", () => {
  const free = screen();
  free.point("pointerdown", 50, 400, "mouse");
  free.point("pointerup", 52, 400, "mouse");
  expect(free.tap).toHaveBeenCalledOnce();
  free.point("pointerdown", 50, 400, "mouse");
  free.point("pointermove", 90, 400, "mouse");
  free.point("pointerup", 50, 400, "mouse");
  expect([free.tap.mock.calls.length, free.sweep.mock.calls.length]).toEqual([1, 1]);
  free.point("pointerdown", 300, 400);
  free.point("pointerup", 300, 400);
  expect(free.tap).toHaveBeenCalledOnce();
  const onSomeone = screen(false);
  onSomeone.point("pointerdown", 50, 400, "mouse");
  onSomeone.point("pointerup", 50, 400, "mouse");
  expect(onSomeone.tap).not.toHaveBeenCalled();
});

test.each(["#menu", "#online-list", "#palette", ".audio-panel"])("%s を開いている間は、見回しも歩きもしない", panel => {
  const { sweep, tap, point } = screen();
  let open = true;
  vi.stubGlobal("document", { querySelector: (selector: string) => (open && selector.includes(panel) ? {} : null) });
  const both = () => {
    point("pointerdown", 300, 400, "mouse");
    point("pointerup", 300, 400, "mouse");
    point("pointerdown", 300, 400);
    point("pointermove", 340, 400);
    point("pointerup", 340, 400);
    return [tap.mock.calls.length, sweep.mock.calls.length];
  };
  expect(both()).toEqual([0, 0]);
  open = false;
  expect(both()).toEqual([1, 1]);
});

test("上からの見え方では何もしない。なぞっている間に使えなくなったら、そこでやめる", () => {
  const { state, sweep, tap, point } = screen();
  state.active = false;
  point("pointerdown", 300, 400, "mouse");
  point("pointerup", 300, 400, "mouse");
  state.active = true;
  point("pointerdown", 300, 400, "mouse");
  state.active = false;
  point("pointermove", 340, 400, "mouse");
  state.active = true;
  point("pointermove", 380, 400, "mouse");
  point("pointerup", 380, 400, "mouse");
  expect([sweep.mock.calls.length, tap.mock.calls.length]).toEqual([0, 0]);
});

test("押したまま使えなくなって戻ったら、離しても歩かない。使えなくなった時点で、ポインターを離す", () => {
  const { state, sweep, tap, point, check, caught } = screen();
  point("pointerdown", 300, 400, "mouse");
  check();
  expect(caught.size).toBe(1);
  state.active = false;
  check();
  expect(caught.size).toBe(0);
  state.active = true;
  point("pointermove", 340, 400, "mouse");
  point("pointerup", 300, 400, "mouse");
  expect([tap.mock.calls.length, sweep.mock.calls.length]).toEqual([0, 0]);
  // 動かしたときに分かった場合も離す。
  point("pointerdown", 300, 400, "mouse");
  state.active = false;
  point("pointermove", 340, 400, "mouse");
  expect(caught.size).toBe(0);
  state.active = true;
  point("pointerdown", 300, 400, "mouse");
  point("pointerup", 300, 400, "mouse");
  expect(tap).toHaveBeenCalledOnce();
});
