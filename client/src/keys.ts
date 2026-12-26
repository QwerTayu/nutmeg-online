import { listenForStick } from "./stick";
import { findPath } from "./path";
import { MAX_PATH_TILES, distance, GRID, MAX_LENGTH, clear, snap, tileOf, type Point, type Path, type Tile, type TownMap } from "@nutmeg/shared";

const up = { x: 0, y: -1 };
const down = { x: 0, y: 1 };
const left = { x: -1, y: 0 };
const right = { x: 1, y: 0 };
const directions = new Map([
  ["ArrowUp", up], ["KeyW", up], ["ArrowDown", down], ["KeyS", down],
  ["ArrowLeft", left], ["KeyA", left], ["ArrowRight", right], ["KeyD", right],
]);

export function changeKeys(keys: readonly string[], code: string, pressed: boolean): readonly string[] {
  if (!directions.has(code) || keys.includes(code) === pressed) return keys;
  return pressed ? [...keys, code] : keys.filter(key => key !== code);
}

export function direction(keys: readonly string[]): Tile | undefined {
  let x = 0, y = 0;
  for (const key of keys) {
    const d = directions.get(key);
    if (d?.x) x = d.x;
    if (d?.y) y = d.y;
  }
  return x || y ? { x, y } : undefined;
}

export function keyPath(map: Pick<TownMap, "walkable" | "doors">, start: Point, step: Tile) {
  const path: [Point, ...Point[]] = [start];
  if (!step.x && !step.y) return { path, more: false };
  const choices = [step];
  if (step.x && step.y) choices.push({ x: step.x, y: 0 }, { x: 0, y: step.y });
  let here = start, length = 0, run = 0;
  let last: Tile | undefined;
  while (true) {
    const tile = tileOf(here);
    if (map.doors.some(d => d.tile.x === tile.x && d.tile.y === tile.y)) break;
    const advance = (d: Tile) => snap({ x: here.x + d.x / GRID, y: here.y + d.y / GRID });
    const d = choices.find(d => clear(map, here, advance(d)));
    if (!d) break;
    const stride = Math.hypot(d.x, d.y) / GRID;
    // 付け替えで前に足す区間を短く保つため、直線も 2 マス以内で区切る。
    const extend = last === d && run + stride <= 2;
    if (length + stride > MAX_LENGTH - 4 || (!extend && path.length >= MAX_PATH_TILES - 4)) {
      return { path, more: true };
    }
    here = advance(d);
    if (extend) path.pop();
    path.push(here);
    run = (extend ? run : 0) + stride;
    length += stride;
    last = d;
  }
  return { path, more: false };
}

// #loading は、町が見えるまで出しておく船の画面（client/loading/）。薄くして開け始めたら（.gone）、もう歩ける。
export const keysBlocked = () => document.querySelector(
  "input:focus, textarea:focus, select:focus, [contenteditable]:focus, dialog[open], :is(#menu,#online-list,#palette):not([hidden]), #loading:not([hidden], .gone)",
);

// paused の間は、押したままのキーとジョイスティックを離したことにし、歩くキーをブラウザに渡す。
export function listenForWalk(turn: (step?: Tile) => void, onMonitor: (event: PointerEvent) => boolean, paused: () => boolean = () => false): () => void {
  const controller = new AbortController();
  let owner: "keys" | "stick" | undefined;
  const update = (source: "keys" | "stick", step?: Tile) => {
    if (!step && owner !== source) return;
    owner = step ? source : undefined;
    turn(step);
  };
  const blocked = () => paused() || keysBlocked();
  const resetStick = listenForStick(step => update("stick", step), blocked, onMonitor, controller.signal);
  let keys: readonly string[] = [];
  const release = () => {
    resetStick();
    keys = [];
    update("keys");
  };
  const handle = (event: KeyboardEvent) => {
    const pressed = event.type === "keydown";
    if (blocked()) return release();
    if (pressed && (event.ctrlKey || event.metaKey || event.altKey || event.isComposing)) return;
    if (!directions.has(event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    const before = direction(keys);
    keys = changeKeys(keys, event.code, pressed);
    const after = direction(keys);
    if (before?.x !== after?.x || before?.y !== after?.y) update("keys", after);
  };
  const guard = () => { if (blocked()) release(); };
  const observer = new MutationObserver(guard);
  observer.observe(document.body, { subtree: true, attributeFilter: ["hidden", "open"] });
  const options = { signal: controller.signal };
  window.addEventListener("keydown", handle, options);
  window.addEventListener("keyup", handle, options);
  window.addEventListener("blur", release, options);
  document.addEventListener("focusin", guard, options);
  return () => {
    controller.abort();
    observer.disconnect();
  };
}

export function tapPath(map: TownMap, point: Point, to: Tile): Path | null {
  const start = snap(point);
  const center = tileOf(start);
  const path = findPath(map, center, to);
  if (!path || !clear(map, start, center)) return null;
  const points: [Point, ...Point[]] = [start];
  let here = start;
  let length = 0;
  for (let i = distance(start, center) ? 0 : 1; i < path.length;) {
    // 壁を回る道では、途中の点が見えなくてもその先へ直進できることがある。
    let j = path.length - 1;
    while (j >= i && !clear(map, here, path[j]!)) j--;
    if (j < i) return null;
    const next = path[j]!;
    length += distance(here, next);
    if (points.length >= MAX_PATH_TILES || length > MAX_LENGTH) return null;
    points.push(next);
    here = next;
    i = j + 1;
  }
  return points;
}
