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
  const steps: (Tile | undefined)[] = [], stop = listenForWalk(step => { steps.push(step); }, () => false, () => paused);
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

test("船の画面（client/loading/）が町を隠している間は、キーで歩いたり話したりできない", () => {
  let shown = true;
  vi.stubGlobal("document", { querySelector: (selector: string) => (shown && selector.includes("#loading:not([hidden], .gone)") ? {} : null) });
  expect(keysBlocked()).toBeTruthy();
  shown = false;
  expect(keysBlocked()).toBeNull();
});
