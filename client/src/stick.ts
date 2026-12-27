import type { Tile } from "@nutmeg/shared";
import { angleOf, apart, headingToward } from "./heading";

// 倒した向きが今の向きからこれだけ離れるまでは、向きを変えない（ラジアン。3 度）。指の震えで、道を送り続けないようにする。
const margin = Math.PI / 60;
const startRadius = 14;
const stopRadius = 10;
// 向きを変える道を、これより続けては送らない（ミリ秒）。
export const TURN_EVERY_MS = 120;

export function stickDirection(x: number, y: number, previous?: Tile): Tile | undefined {
  const radius = Math.hypot(x, y);
  if (radius < (previous ? stopRadius : startRadius)) return;
  const angle = Math.atan2(y, x);
  if (previous && apart(angle, angleOf(previous)) < margin) return previous;
  const next = headingToward(angle);
  return next.x === previous?.x && next.y === previous.y ? previous : next;
}

// 歩き始めと止まるときは、すぐに送る。続けて曲がるときは、間を空けて、いちばん新しい向きだけを送る。
export function stickInput(turn: (step?: Tile) => void) {
  let step: Tile | undefined, sentAt = -Infinity;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    clearTimeout(waiting);
    waiting = undefined;
    sentAt = performance.now();
    turn(step);
  };
  return (x: number, y: number) => {
    const next = stickDirection(x, y, step);
    if (next === step) return;
    const wait = step && next ? sentAt + TURN_EVERY_MS - performance.now() : 0;
    step = next;
    if (wait <= 0) send();
    else waiting ??= setTimeout(send, wait);
  };
}

export function firstHint(storage: Pick<Storage, "getItem" | "setItem">) {
  const key = "stick-hint";
  if (storage.getItem(key)) return false;
  storage.setItem(key, "1");
  return true;
}

export function listenForStick(turn: (step?: Tile) => void, blocked: () => unknown,
  onMonitor: (event: PointerEvent) => boolean, signal: AbortSignal) {
  const canvas = document.querySelector("#game canvas") as HTMLCanvasElement;
  const base = document.querySelector<HTMLElement>("#stick")!;
  const knob = base.querySelector<HTMLElement>("div")!;
  const hint = document.querySelector<HTMLElement>("#stick-hint")!;
  const hideHint = () => { hint.hidden = true; };
  if (matchMedia("(pointer: coarse)").matches) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // 案内は 1 回しか出さない。船の画面（client/loading/）の下に出して終わらないように、開くまで待つ。
    const offer = () => {
      if (window.loading?.over === false) {
        timer = setTimeout(offer, 200);
        return;
      }
      try {
        if (!firstHint(localStorage)) return;
        hint.hidden = false;
        timer = setTimeout(hideHint, 6000);
      } catch { /* 保存できない端末では案内を省く。 */ }
    };
    offer();
    signal.addEventListener("abort", () => clearTimeout(timer));
  }
  const input = stickInput(step => {
    if (step) hideHint();
    turn(step);
  });
  let start: PointerEvent | undefined;
  const reset = () => {
    if (!start) return;
    const id = start.pointerId;
    start = undefined;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    base.hidden = true;
    knob.style.transform = "";
    input(0, 0);
  };
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch" || !event.isPrimary || start || blocked() || onMonitor(event)) return;
    event.preventDefault();
    start = event;
    canvas.setPointerCapture(event.pointerId);
    base.style.left = event.clientX + "px";
    base.style.top = event.clientY + "px";
    base.hidden = false;
  }, { signal });
  canvas.addEventListener("pointermove", event => {
    if (!start || event.pointerId !== start.pointerId) return;
    if (blocked()) return reset();
    const x = event.clientX - start.clientX;
    const y = event.clientY - start.clientY;
    const scale = Math.min(1, (base.clientWidth - knob.offsetWidth) / 2 / Math.hypot(x, y));
    knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
    input(x, y);
  }, { signal });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    canvas.addEventListener(type, event => { if (event.pointerId === start?.pointerId) reset(); }, { signal });
  }
  signal.addEventListener("abort", () => {
    hideHint();
    reset();
  });
  return reset;
}
