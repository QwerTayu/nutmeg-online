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

export function listenForStick(turn: (step?: Tile) => void, blocked: () => unknown, signal: AbortSignal) {
  const base = document.querySelector<HTMLElement>("#stick")!;
  const knob = base.querySelector<HTMLElement>("div")!;
  const input = stickInput(turn);
  let pointer: number | undefined;
  const reset = () => {
    if (pointer === undefined) return;
    if (base.hasPointerCapture(pointer)) base.releasePointerCapture(pointer);
    pointer = undefined;
    base.classList.remove("held");
    knob.style.transform = "";
    input(0, 0);
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    if (blocked()) return reset();
    const box = base.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const scale = Math.min(1, (base.clientWidth - knob.offsetWidth) / 2 / Math.hypot(x, y));
    knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
    input(x, y);
  };
  base.hidden = false;
  base.addEventListener("pointerdown", event => {
    if (pointer !== undefined || blocked() || event.button !== 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    base.setPointerCapture(pointer);
    base.classList.add("held");
    move(event);
  }, { signal });
  base.addEventListener("pointermove", move, { signal });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    base.addEventListener(type, event => { if (event.pointerId === pointer) reset(); }, { signal });
  }
  signal.addEventListener("abort", () => {
    base.hidden = true;
    reset();
  });
  return reset;
}
