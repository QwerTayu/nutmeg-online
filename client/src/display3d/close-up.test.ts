import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CloseUp } from "./close-up";

// フォーカスの移り方だけを、DOM の代わりのもので見る。
let active: Part | null;
class Part extends EventTarget {
  hidden = false;
  isConnected = true;
  constructor(private readonly tag: string) { super(); }
  matches(selector: string) { return selector.split(", ").includes(this.tag); }
  focus() { move(this); }
}
// null は、板や地面を押してフォーカスが外れたとき（body に移る）。
function move(to: Part | null): void {
  const from = active;
  active = to;
  if (from !== to) from?.dispatchEvent(Object.assign(new Event("blur"), { relatedTarget: to }));
  to?.dispatchEvent(new Event("focus"));
}

const body = {};
let back: Part;
let page: EventTarget;
// 開いている欄。
let panel: string | undefined;
beforeEach(() => {
  back = new Part("button");
  active = null;
  page = new EventTarget();
  panel = undefined;
  vi.stubGlobal("HTMLButtonElement", Part);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", { body, get activeElement() { return active ?? body; }, getElementById: () => back, querySelector: (selector: string) => (panel !== undefined && selector.includes(panel) ? {} : null) });
});
afterEach(() => { vi.unstubAllGlobals(); });

const opened = (before: Part) => {
  active = before;
  const closeUp = new CloseUp(() => {});
  closeUp.enter(before as unknown as HTMLElement);
  expect(active).toBe(back);
  return closeUp;
};

test("板の外を押して戻ると、寄る前のところにフォーカスを返す", () => {
  const menu = new Part("button"), closeUp = opened(menu);
  move(null);
  closeUp.leave();
  expect(active).toBe(menu);
});

test("寄っている間にほかの欄へ移していたら、板の外を押して戻っても、フォーカスを動かさない", () => {
  const closeUp = opened(new Part("button"));
  move(new Part("input"));
  move(null);
  closeUp.leave();
  expect(active).toBeNull();
});

test("寄る前に文字の欄にいたときは、戻っても文字の欄に返さない", () => {
  const say = new Part("input"), closeUp = opened(say);
  closeUp.leave();
  expect(active).not.toBe(say);
});

test.each(["dialog[open]", "#menu", "#online-list", "#palette", ".audio-panel"])("%s を開いている間の Esc では戻らず、閉じたあとの Esc で戻る", opening => {
  const closeUp = opened(new Part("button")), escape = () => page.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape", isComposing: false }));
  panel = opening;
  escape();
  expect(closeUp.open).toBe(true);
  panel = undefined;
  escape();
  expect(closeUp.open).toBe(false);
});

test("戻り終えるまでは、人を追う見え方に戻ったと見ない", () => {
  const closeUp = opened(new Part("button"));
  closeUp.advance(1);
  expect(closeUp.settled).toBe(false);
  closeUp.leave();
  closeUp.advance(0.3);
  expect([closeUp.open, closeUp.settled]).toEqual([false, false]);
  closeUp.advance(0.3);
  expect(closeUp.settled).toBe(true);
});
