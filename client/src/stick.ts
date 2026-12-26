import type { Tile } from "@nutmeg/shared";

const sector = Math.PI / 4;
const margin = Math.PI / 36;
const startRadius = 14;
const stopRadius = 10;

export function stickDirection(x: number, y: number, previous?: Tile): Tile | undefined {
  const radius = Math.hypot(x, y);
  if (radius < (previous ? stopRadius : startRadius)) return;
  if (previous && (x * previous.x + y * previous.y) >=
    radius * Math.hypot(previous.x, previous.y) * Math.cos(sector / 2 + margin)) return previous;
  const angle = Math.round(Math.atan2(y, x) / sector) * sector;
  return { x: Math.round(Math.cos(angle)) || 0, y: Math.round(Math.sin(angle)) || 0 };
}

export function stickInput(turn: (step?: Tile) => void) {
  let step: Tile | undefined;
  return (x: number, y: number) => {
    const next = stickDirection(x, y, step);
    if (next === step) return;
    step = next;
    turn(step);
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
