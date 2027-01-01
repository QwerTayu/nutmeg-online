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

// ジョイスティックの細かい向きは、次々に変わる。先の長い道を毎回みんなに送らないよう、この長さ（マス）で切り、着く前に続きを送る。
const STICK_REACH = 12;
// 壁に当たったとき、壁に沿う向きとの差がこれより小さければ滑る（cos。67.5 度）。壁にほぼ正面から向かうときは、その場で止まる。
const SLIDE = Math.cos((3 * Math.PI) / 8);

// 向き step（heading.ts）に、歩ける限り進む道。壁に当たったら、壁に沿って縦か横に滑る。
function choicesOf(step: Tile): Tile[] {
  const choices = [step];
  // 細かい向きは 1 歩が長い。壁の手前では、同じ向きに近い短い 1 歩で、壁ぎわまで寄る。
  for (let n = 2; n < 16; n *= 2) {
    const short = { x: Math.round(step.x / n) || 0, y: Math.round(step.y / n) || 0 };
    if (short.x && short.y) choices.push(short);
  }
  const long = Math.hypot(step.x, step.y);
  const slides = [{ x: Math.sign(step.x), y: 0, by: Math.abs(step.x) / long }, { x: 0, y: Math.sign(step.y), by: Math.abs(step.y) / long }];
  for (const { x, y, by } of slides.sort((a, b) => b.by - a.by)) if (by > SLIDE && by < 1) choices.push({ x, y });
  return choices;
}

export function keyPath(map: Pick<TownMap, "walkable" | "doors">, start: Point, step: Tile) {
  const path: [Point, ...Point[]] = [start];
  if (!step.x && !step.y) return { path, more: false };
  const choices = choicesOf(step), reach = Math.max(Math.abs(step.x), Math.abs(step.y)) > 1 ? STICK_REACH : MAX_LENGTH - 4;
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
    if (length + stride > reach || (!extend && path.length >= MAX_PATH_TILES - 4)) {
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
// 自分の目線と見晴らし台で、見回しと歩きを止める所。スピーカーとマイクの設定を開いている間も止める。上からの見え方では、設定を開いたまま歩ける。
export const lookBlocked = () => keysBlocked() ?? document.querySelector(".audio-panel:not([hidden])");

// 自分の目線での操作。on の間は、左右の矢印キーで歩かずに向きを変える（spin。右が 1、左が -1、離したら 0）。ジョイスティックは左半分だけにする。
export type EyesKeys = { readonly on: () => boolean; readonly spin: (by: number) => void };
const spins = new Map([["ArrowLeft", -1], ["ArrowRight", 1]]);

// 押したままのキーを、今の見え方の働きに合わせ直す（sync。変わらなければ何もしないので、毎フレーム呼んでよい）。
// 押しているキーとジョイスティックを、全部離したことにする（release）。聞くのをやめる（stop）。
export type WalkKeys = { readonly sync: () => void; readonly release: () => void; readonly stop: () => void };

// paused の間は、押したままのキーとジョイスティックを離したことにし、歩くキーをブラウザに渡す。
export function listenForWalk(turn: (step?: Tile) => void, onMonitor: (event: PointerEvent) => boolean, paused: () => boolean = () => false, eyes: EyesKeys = { on: () => false, spin: () => {} }): WalkKeys {
  const controller = new AbortController();
  let owner: "keys" | "stick" | undefined;
  const update = (source: "keys" | "stick", step?: Tile) => {
    if (!step && owner !== source) return;
    owner = step ? source : undefined;
    turn(step);
  };
  const blocked = () => paused() || (eyes.on() ? lookBlocked() : keysBlocked());
  const resetStick = listenForStick(step => update("stick", step), blocked, onMonitor, controller.signal, eyes.on);
  let keys: readonly string[] = [];
  // 最後に伝えた、歩く向きと、回る向き。
  let walking: Tile | undefined, spinning = 0;
  const tell = () => {
    const on = eyes.on(), step = direction(on ? keys.filter(key => !spins.has(key)) : keys), by = (on && spins.get(keys.findLast(key => spins.has(key)) ?? "")) || 0;
    if (by !== spinning) eyes.spin(spinning = by);
    if (step?.x === walking?.x && step?.y === walking?.y) return;
    walking = step;
    update("keys", step);
  };
  const release = () => {
    resetStick();
    keys = [];
    tell();
    update("keys");
  };
  const handle = (event: KeyboardEvent) => {
    const pressed = event.type === "keydown";
    if (blocked()) return release();
    if (pressed && (event.ctrlKey || event.metaKey || event.altKey || event.isComposing)) return;
    if (!directions.has(event.code)) return;
    event.preventDefault();
    if (event.repeat) return;
    keys = changeKeys(keys, event.code, pressed);
    tell();
  };
  const guard = () => { if (blocked()) release(); };
  const observer = new MutationObserver(guard);
  observer.observe(document.body, { subtree: true, attributeFilter: ["hidden", "open"] });
  const options = { signal: controller.signal };
  window.addEventListener("keydown", handle, options);
  window.addEventListener("keyup", handle, options);
  window.addEventListener("blur", release, options);
  document.addEventListener("focusin", guard, options);
  const stop = () => {
    controller.abort();
    observer.disconnect();
  };
  return { sync: tell, release, stop };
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
