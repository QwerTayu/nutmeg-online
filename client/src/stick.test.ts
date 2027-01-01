import { expect, test, vi } from "vitest";
import { angleOf, apart } from "./heading";
import { TURN_EVERY_MS, firstHint, listenForStick, offerHint, stickDirection, stickInput } from "./stick";

const right = { x: 1, y: 0 };
const diagonal = { x: 1, y: 1 };
const at = (degrees: number, previous?: typeof right) => {
  const angle = degrees * Math.PI / 180;
  return stickDirection(30 * Math.cos(angle), 30 * Math.sin(angle), previous);
};

test("倒した角から 4 度以内の向きになり、上下左右と斜めはちょうどその向きになる", () => {
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
    if (x || y) expect(stickDirection(x * 30, y * 30)).toEqual({ x, y });
  }
  for (let degrees = 0; degrees < 360; degrees++) expect(apart(angleOf(at(degrees)!), degrees * Math.PI / 180)).toBeLessThan(4 * Math.PI / 180);
});

test("今の向きから 3 度離れるまでは、前の向きを保つ", () => {
  expect(at(2.9, diagonal)).not.toEqual(diagonal);
  expect(at(47.9, diagonal)).toBe(diagonal);
  expect(at(42.1, diagonal)).toBe(diagonal);
  expect(at(52, diagonal)).not.toEqual(diagonal);
  const left = { x: -1, y: 0 };
  expect(at(-179, left)).toBe(left);
});

test("14 px から歩き、10 px 未満で止まる", () => {
  expect(stickDirection(13, 0)).toBeUndefined();
  expect(stickDirection(14, 0)).toEqual(right);
  expect(stickDirection(10, 0, right)).toEqual(right);
  expect(stickDirection(9, 0, right)).toBeUndefined();
});

test("倒したときと離したときはすぐに送り、続けて曲げたときは、間を空けて最後の向きだけを送る", () => {
  vi.useFakeTimers();
  try {
    const turn = vi.fn(), move = stickInput(turn);
    move(0, 0);
    move(20, 0);
    expect(turn.mock.calls).toEqual([[right]]);
    for (const y of [5, 10, 20, 30]) move(30, y);
    expect(turn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(TURN_EVERY_MS);
    expect(turn.mock.calls).toEqual([[right], [diagonal]]);
    move(0, 30);
    move(0, 0);
    move(0, 0);
    vi.advanceTimersByTime(1000);
    expect(turn.mock.calls).toEqual([[right], [diagonal], [undefined]]);
  } finally {
    vi.useRealTimers();
  }
});

test("案内を端末ごとに一度だけ出す", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: values.set.bind(values) };
  expect(firstHint(storage)).toBe(true);
  expect(firstHint(storage)).toBe(false);
});

test("自分の目線では、左半分に触れた指だけで歩く。右半分の指が先でもよい", () => {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture() {}, hasPointerCapture: () => false, getBoundingClientRect: () => ({ left: 0, width: 390 }) });
  const base = { hidden: true, style: {}, clientWidth: 116, querySelector: () => ({ style: {}, offsetWidth: 46 }) };
  vi.stubGlobal("document", { querySelector: (selector: string) => selector === "#game canvas" ? canvas : selector === "#stick" ? base : {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const controller = new AbortController();
  let split = true;
  try {
    const turn = vi.fn();
    listenForStick(turn, () => false, () => false, controller.signal, () => split);
    const touch = (type: string, clientX: number, isPrimary: boolean) =>
      canvas.dispatchEvent(Object.assign(new Event(type), { pointerType: "touch", pointerId: isPrimary ? 1 : 2, isPrimary, clientX, clientY: 400 }));
    touch("pointerdown", 300, true);
    expect(base.hidden).toBe(true);
    touch("pointerdown", 100, false);
    expect(base.hidden).toBe(false);
    touch("pointermove", 120, false);
    touch("pointermove", 200, true);
    touch("pointerup", 120, false);
    expect(turn.mock.calls).toEqual([[right], [undefined]]);
    // 上から見ている間は、今までどおり、1 本目の指ならどこでも。
    split = false;
    touch("pointerdown", 100, false);
    expect(base.hidden).toBe(true);
    touch("pointerdown", 300, true);
    expect(base.hidden).toBe(false);
  } finally {
    controller.abort();
    vi.unstubAllGlobals();
  }
});

test.each([[195, 422], [2, 3]])("指を置いた (%i, %i) を中心にし、離すと止まる", (clientX, clientY) => {
  const canvas = Object.assign(new EventTarget(), { setPointerCapture() {}, hasPointerCapture: () => false });
  const base = { hidden: true, style: {}, clientWidth: 116, querySelector: () => ({ style: {}, offsetWidth: 46 }) };
  vi.stubGlobal("document", { querySelector: (selector: string) =>
    selector === "#game canvas" ? canvas : selector === "#stick" ? base : {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const controller = new AbortController();
  try {
    const turn = vi.fn();
    listenForStick(turn, () => false, () => false, controller.signal);
    const touch = (type: string, dx = 0) => canvas.dispatchEvent(Object.assign(new Event(type), {
      pointerType: "touch", pointerId: 1, isPrimary: true, clientX: clientX + dx, clientY,
    }));
    touch("pointerdown");
    expect(base.hidden).toBe(false);
    expect(base.style).toEqual({ left: clientX + "px", top: clientY + "px" });
    expect(turn).not.toHaveBeenCalled();
    touch("pointermove", 20);
    touch("pointerup");
    expect(turn.mock.calls).toEqual([[right], [undefined]]);
    expect(base.hidden).toBe(true);
  } finally {
    controller.abort();
    vi.unstubAllGlobals();
  }
});

test("初めの案内は、船の画面（client/loading/）が開いてから出し、6 秒で消す", () => {
  vi.useFakeTimers();
  const canvas = Object.assign(new EventTarget(), { hasPointerCapture: () => false });
  const hint = { hidden: true }, base = { hidden: true, style: {}, querySelector: () => ({ style: {} }) }, saved = new Map<string, string>();
  const parts: Record<string, unknown> = { "#game canvas": canvas, "#stick": base, "#stick-hint": hint };
  const page = Object.assign(new EventTarget(), { loading: { over: false } }), controller = new AbortController();
  vi.stubGlobal("window", page);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("document", { querySelector: (selector: string) => parts[selector] });
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  try {
    listenForStick(() => {}, () => false, () => false, controller.signal);
    vi.advanceTimersByTime(10_000);
    expect([hint.hidden, saved.size]).toEqual([true, 0]);
    page.loading.over = true;
    vi.advanceTimersByTime(1000);
    expect(hint.hidden).toBe(false);
    vi.advanceTimersByTime(6000);
    expect(hint.hidden).toBe(true);
  } finally {
    controller.abort();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("歩く案内が出ている間に目線の案内に替わっても、前の案内の時間切れで消さない", () => {
  vi.useFakeTimers();
  const hint = { hidden: true, textContent: "" }, saved = new Map<string, string>();
  vi.stubGlobal("window", { loading: { over: true } });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("document", { querySelector: () => hint });
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  try {
    offerHint();
    vi.advanceTimersByTime(4000);
    const hide = offerHint("eyes-hint", "左で歩く・右で見回す");
    vi.advanceTimersByTime(4000);
    expect([hint.hidden, hint.textContent]).toEqual([false, "左で歩く・右で見回す"]);
    hide();
    expect(hint.hidden).toBe(true);
    // 2 回目は出さない。
    offerHint("eyes-hint", "左で歩く・右で見回す");
    expect(hint.hidden).toBe(true);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
