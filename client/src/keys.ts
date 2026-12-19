import { MAX_PATH_TILES, type Motion, type Path, type Tile, type TownMap } from "@nutmeg/shared";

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
  return directions.get(keys.at(-1) ?? "");
}

export function steps(keys: readonly string[]): [Tile?, Tile?] {
  const first = direction(keys);
  if (!first) return [];
  for (const key of [...keys].reverse()) {
    const other = directions.get(key);
    if (other && other.x * first.x + other.y * first.y === 0) return [first, other];
  }
  return [first];
}

export function stopTile(motion: Motion, now: number): Tile | undefined {
  const travelled = Math.max(0, now - motion.startedAt) * motion.speed / 1000;
  return motion.path[Math.floor(travelled) + 1];
}

export function keyPath(map: Pick<TownMap, "walkable" | "doors">, start: Tile, step: Tile, other?: Tile): Path {
  const path: [Tile, ...Tile[]] = [start];
  let tile = start;
  while (path.length < MAX_PATH_TILES) {
    if (map.doors.some(d => d.tile.x === tile.x && d.tile.y === tile.y)) break;
    let next = { x: tile.x + step.x, y: tile.y + step.y };
    if (map.walkable(next)) {
      if (other) [step, other] = [other, step];
    } else {
      if (!other) break;
      next = { x: tile.x + other.x, y: tile.y + other.y };
      if (!map.walkable(next)) break;
    }
    tile = next;
    path.push(tile);
  }
  return path;
}

export const keysBlocked = () => document.querySelector(
  "input:focus, textarea:focus, select:focus, [contenteditable]:focus, dialog[open], :is(#menu,#online-list,#palette):not([hidden])",
);

export function listenForWalk(turn: (step?: Tile, other?: Tile) => void): () => void {
  let keys: readonly string[] = [];
  const release = () => {
    if (!keys.length) return;
    keys = [];
    turn();
  };
  const blocked = keysBlocked;
  const handle = (event: KeyboardEvent) => {
    const pressed = event.type === "keydown";
    if (blocked()) return release();
    if (pressed && (event.ctrlKey || event.metaKey || event.altKey || event.isComposing)) return;
    if (!directions.has(event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    const before = steps(keys);
    keys = changeKeys(keys, event.code, pressed);
    const after = steps(keys);
    if (before[0] !== after[0] || before[1] !== after[1]) turn(...after);
  };
  const guard = () => { if (keys.length && blocked()) release(); };
  const observer = new MutationObserver(guard);
  observer.observe(document.body, { subtree: true, attributeFilter: ["hidden", "open"] });
  const controller = new AbortController();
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
