import { type MapId, type MemberId, OUTDOOR, type Presence, TOWN, standingAt, withBuildings } from "@nutmeg/shared";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); });

// Minimap が触る所だけの、画面の部品の代わり。
class El {
  readonly style: Record<string, string> & { setProperty?: () => void } = Object.defineProperty({}, "setProperty", { value: () => {} });
  readonly dataset: Record<string, string> = {};
  readonly children: El[] = [];
  readonly classList = { toggle: () => {} };
  textContent = "";
  constructor(readonly tag = "div") {}
  append(...more: El[]): void { this.children.push(...more); }
  replaceChildren(): void {}
  before(): void {}
  after(): void {}
  querySelector(): null { return null; }
  getContext() { return { scale: () => {}, fillRect: () => {}, fillStyle: "" }; }
}

async function minimap() {
  const made = new Map<string, El>();
  for (const name of ["HTMLElement", "HTMLButtonElement", "HTMLDialogElement", "HTMLDivElement", "HTMLCanvasElement"]) vi.stubGlobal(name, El);
  vi.stubGlobal("document", {
    getElementById: (id: string) => made.get(id) ?? made.set(id, new El()).get(id),
    createElement: (tag: string) => new El(tag),
  });
  const { Minimap } = await import("./minimap-view");
  return { made, map: new Minimap(() => true) };
}

test("場所の分からない人は点だけを消し、ほかの人の点は出す", async () => {
  const { made, map } = await minimap();
  const people = [["1", "belfry", 4, 8], ["2", OUTDOOR.id, 20, 21]].map(([id, where, x, y]): Presence =>
    ({ memberId: id as MemberId, name: "旅人" + id, map: where as MapId, motion: standingAt({ x: Number(x), y: Number(y) }, 0) }));
  const members = new Map(people.map(p => [p.memberId, p]));
  const shown = () => made.get("chart")!.children.filter(({ tag }) => tag === "button").map(({ style }) => style.display ?? "");
  for (const [stage, first] of [[4, ""], [3, "none"], [4, ""]] as const) {
    map.workshops([], withBuildings(TOWN, stage, []));
    map.show(members, "1" as MemberId, 0);
    expect(shown()).toEqual([first, ""]);
  }
});

test("全体マップの名前の札が重ならない", async () => {
  const { made } = await minimap();
  const spans = made.get("chart")!.children.filter(({ tag }) => tag === "span");
  expect(spans.length).toBeGreaterThan(6);
  // 字は 12px、行は 1.2 倍、全角 1 字を 1em と数える。区画の 6 枚は左端、建物は真ん中で置く（minimap.css）。幅は、スマホの画面の地図。
  const FONT = 12, WIDTH = 358;
  const boxes = spans.map(({ textContent: name, style }, i) => {
    const w = name.length * FONT, x = parseFloat(style.left!) / 100 * WIDTH, top = parseFloat(style.top!) / 100 * WIDTH, left = i < 6 ? x : x - w / 2;
    return { name, left, right: left + w, top, bottom: top + FONT * 1.2 };
  });
  expect(boxes.flatMap((a, i) => boxes.slice(i + 1)
    .filter(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
    .map(b => `${a.name} と ${b.name}`))).toEqual([]);
});
