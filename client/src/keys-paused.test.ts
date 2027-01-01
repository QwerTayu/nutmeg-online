import type { Tile } from "@nutmeg/shared";
import { afterEach, expect, test, vi } from "vitest";
import { keysBlocked, listenForWalk } from "./keys";

afterEach(() => { vi.unstubAllGlobals(); });

test("歩けない間に入ると、押したままの向きを離し、矢印キーを奪わず、戻ったあとに前の向きが残らない", () => {
  const page = new EventTarget(), doc = new EventTarget();
  const part = () => Object.assign(new EventTarget(), { hidden: true, style: {}, querySelector: () => ({ style: {} }), hasPointerCapture: () => false });
  const parts: Record<string, unknown> = { "#game canvas": part(), "#stick": part(), "#stick-hint": part() };
  vi.stubGlobal("window", page);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("document", Object.assign(doc, { body: {}, querySelector: (selector: string) => parts[selector] ?? null }));
  let paused = false;
  const steps: (Tile | undefined)[] = [], { stop } = listenForWalk(step => { steps.push(step); }, () => false, () => paused);
  const key = (type: string, code: string) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, repeat: false });
    page.dispatchEvent(event);
    return event;
  };
  key("keydown", "ArrowRight");
  expect(steps.at(-1)).toEqual({ x: 1, y: 0 });
  paused = true;
  // 「戻る」にフォーカスが移ったとき。
  doc.dispatchEvent(new Event("focusin"));
  expect(steps.at(-1)).toBeUndefined();
  expect(key("keydown", "ArrowDown").defaultPrevented).toBe(false);
  expect(steps.at(-1)).toBeUndefined();
  paused = false;
  key("keydown", "ArrowUp");
  expect(steps.at(-1)).toEqual({ x: 0, y: -1 });
  stop();
});

test("自分の目線では、左右の矢印で向きを変え、上下と W・S・A・D で歩く。欄を開くと、どちらも離したことになる", () => {
  const page = new EventTarget(), doc = new EventTarget();
  const part = () => Object.assign(new EventTarget(), { hidden: true, style: {}, querySelector: () => ({ style: {} }), hasPointerCapture: () => false });
  const parts: Record<string, unknown> = { "#game canvas": part(), "#stick": part(), "#stick-hint": part() };
  vi.stubGlobal("window", page);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("document", Object.assign(doc, { body: {}, querySelector: (selector: string) => parts[selector] ?? null }));
  let paused = false, on = true;
  const told: unknown[] = [], { stop } = listenForWalk(step => { told.push(step ?? "止まる"); }, () => false, () => paused, { on: () => on, spin: by => { told.push(by); } });
  const key = (type: string, code: string) => { page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false })); };
  const since = () => told.splice(0);
  key("keydown", "ArrowUp");
  key("keydown", "ArrowRight");
  expect(since()).toEqual([{ x: 0, y: -1 }, 1]);
  key("keydown", "ArrowLeft");
  key("keyup", "ArrowLeft");
  key("keyup", "ArrowRight");
  expect(since()).toEqual([-1, 1, 0]);
  key("keydown", "KeyD");
  expect(since()).toEqual([{ x: 1, y: -1 }]);
  key("keydown", "ArrowLeft");
  paused = true;
  doc.dispatchEvent(new Event("focusin"));
  expect(since()).toEqual([-1, 0, "止まる"]);
  paused = false;
  // 回している間に上からの見え方に戻っても、離したら回るのをやめる。
  key("keydown", "ArrowLeft");
  on = false;
  key("keyup", "ArrowLeft");
  expect(since()).toEqual([-1, 0]);
  key("keydown", "ArrowRight");
  expect(since()).toEqual([{ x: 1, y: 0 }]);
  stop();
});

test("左右の矢印を押したまま見え方を切り替えると、新しい見え方の働きになる。離したことにすると、回るのも止まる", () => {
  const page = new EventTarget(), doc = new EventTarget();
  const part = () => Object.assign(new EventTarget(), { hidden: true, style: {}, querySelector: () => ({ style: {} }), hasPointerCapture: () => false });
  const parts: Record<string, unknown> = { "#game canvas": part(), "#stick": part(), "#stick-hint": part() };
  vi.stubGlobal("window", page);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("document", Object.assign(doc, { body: {}, querySelector: (selector: string) => parts[selector] ?? null }));
  let on = false;
  const told: unknown[] = [], { sync, release, stop } = listenForWalk(step => { told.push(step ?? "止まる"); }, () => false, () => false, { on: () => on, spin: by => { told.push(by); } });
  const press = (code: string) => { page.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { code, repeat: false })); };
  const since = () => told.splice(0);
  press("ArrowRight");
  sync();
  expect(since()).toEqual([{ x: 1, y: 0 }]);
  on = true;
  sync();
  sync();
  expect(since()).toEqual([1, "止まる"]);
  on = false;
  sync();
  expect(since()).toEqual([0, { x: 1, y: 0 }]);
  on = true;
  sync();
  since();
  release();
  sync();
  expect(since()).toEqual([0]);
  stop();
});

test("マイクの設定を開いている間は、上からの見え方では歩け、自分の目線では歩かず回らない", () => {
  const page = new EventTarget(), doc = new EventTarget();
  const part = () => Object.assign(new EventTarget(), { hidden: true, style: {}, querySelector: () => ({ style: {} }), hasPointerCapture: () => false });
  const parts: Record<string, unknown> = { "#game canvas": part(), "#stick": part(), "#stick-hint": part() };
  vi.stubGlobal("window", page);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("document", Object.assign(doc, { body: {}, querySelector: (selector: string) => parts[selector] ?? (selector.includes(".audio-panel") ? {} : null) }));
  let on = false;
  const told: unknown[] = [], { stop } = listenForWalk(step => { told.push(step ?? "止まる"); }, () => false, () => false, { on: () => on, spin: by => { told.push(by); } });
  const press = (type: string, code: string) => { page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false })); };
  press("keydown", "ArrowRight");
  press("keyup", "ArrowRight");
  expect(told.splice(0)).toEqual([{ x: 1, y: 0 }, "止まる"]);
  on = true;
  for (const code of ["ArrowRight", "KeyW"]) press("keydown", code);
  expect(told).toEqual([]);
  stop();
});

test("船の画面（client/loading/）が町を隠している間は、キーで歩いたり話したりできない", () => {
  let shown = true;
  vi.stubGlobal("document", { querySelector: (selector: string) => (shown && selector.includes("#loading:not([hidden], .gone)") ? {} : null) });
  expect(keysBlocked()).toBeTruthy();
  shown = false;
  expect(keysBlocked()).toBeNull();
});
